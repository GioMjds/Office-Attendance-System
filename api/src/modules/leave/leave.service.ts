import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import {
  DomainException,
  conflict,
  conflictOr,
  notFound,
  required,
  unprocessable,
} from '../../common/errors/domain.exception.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import { ClockService } from '../../common/time/clock.service.js';
import { toDateOnly } from '../../common/utils/date-only.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { ScopeService } from '../access/scope.service.js';
import { AuditService, type DbTransaction } from '../audit/audit.service.js';
import { SchedulesService } from '../schedules/schedules.service.js';
import { countLeaveDays } from './domain/count-leave-days.js';
import { leaveRangesOverlap } from './domain/leave-range-overlap.js';
import { sumLedgerEntries } from './domain/ledger-balance.js';
import type {
  LeaveApprovedPayload,
  LeaveCancelledPayload,
  LeaveRejectedPayload,
  LeaveRequestedPayload,
} from './leave.events.js';
import {
  leaveBalanceResponseSchema,
  type CreateLeaveRequestInput,
  type CreateLeaveTypeInput,
  type DecideLeaveRequestInput,
  type LeaveBalanceQuery,
  type ListLeaveRequestsQuery,
  type ListLeaveTypesQuery,
  type UpdateLeaveTypeInput,
} from './leave.schema.js';
import type {
  LeaveLedgerRow,
  LeaveRequestRow,
  LeaveTypeRow,
} from './leave.types.js';
import {
  isVisible,
  mapLeaveRequest,
  mapLeaveType,
  mapLedgerEntry,
} from './leave.utils.js';

@Injectable()
export class LeaveService {
  private readonly logger = new Logger(LeaveService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly schedules: SchedulesService,
    private readonly events: EventEmitter2,
  ) {}

  async listLeaveTypes(
    query: ListLeaveTypesQuery,
  ): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    const q = this.prisma.db.orm.public.LeaveType;
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((t) => t.name.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapLeaveType), total.n, page);
  }

  async getLeaveType(id: string) {
    return mapLeaveType(await this.leaveTypeOrThrow(id));
  }

  async createLeaveType(
    actor: AuthenticatedActor,
    input: CreateLeaveTypeInput,
  ) {
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const created = await tx.orm.public.LeaveType.create({
          name: input.name,
          annualAllowance: input.annualAllowance,
          isPaid: input.isPaid,
          active: input.active,
        });
        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'leave_type.created',
          entity: 'leave_type',
          entityId: created.id,
          after: {
            name: created.name,
            annualAllowance: created.annualAllowance,
            isPaid: created.isPaid,
            active: created.active,
          },
        });
        return mapLeaveType(created);
      });
    } catch (err) {
      throw conflictOr(
        err,
        'LEAVE_TYPE_NAME_TAKEN',
        'A leave type with this name already exists.',
      );
    }
  }

  async updateLeaveType(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateLeaveTypeInput,
  ) {
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const before = await tx.orm.public.LeaveType.where({ id })
          .forUpdate()
          .first();
        if (!before)
          throw notFound('LEAVE_TYPE_NOT_FOUND', 'Leave type not found.');
        const patch: {
          name?: string;
          annualAllowance?: number;
          isPaid?: boolean;
          active?: boolean;
        } = {};
        if (input.name !== undefined) patch.name = input.name;
        if (input.annualAllowance !== undefined)
          patch.annualAllowance = input.annualAllowance;
        if (input.isPaid !== undefined) patch.isPaid = input.isPaid;
        if (input.active !== undefined) patch.active = input.active;
        const updated = required(
          await tx.orm.public.LeaveType.where({ id }).update(patch),
          () => notFound('LEAVE_TYPE_NOT_FOUND', 'Leave type not found.'),
        );
        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'leave_type.updated',
          entity: 'leave_type',
          entityId: id,
          before: {
            name: before.name,
            annualAllowance: before.annualAllowance,
            isPaid: before.isPaid,
            active: before.active,
          },
          after: {
            name: updated.name,
            annualAllowance: updated.annualAllowance,
            isPaid: updated.isPaid,
            active: updated.active,
          },
        });
        return mapLeaveType(updated);
      });
    } catch (err) {
      throw conflictOr(
        err,
        'LEAVE_TYPE_NAME_TAKEN',
        'A leave type with this name already exists.',
      );
    }
  }

  async createRequest(
    actor: AuthenticatedActor,
    input: CreateLeaveRequestInput,
  ) {
    const reason = input.reason ?? null;
    if (actor.role === 'employee' && !reason) {
      throw unprocessable(
        'LEAVE_REASON_REQUIRED',
        'A reason is required for leave requests.',
      );
    }
    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, actor.employeeId);

      const leaveType = await tx.orm.public.LeaveType.where({
        id: input.leaveTypeId,
      }).first();
      if (!leaveType)
        throw unprocessable('LEAVE_TYPE_NOT_FOUND', 'Leave type not found.');
      if (!leaveType.active)
        throw unprocessable(
          'LEAVE_TYPE_INACTIVE',
          'This leave type is not active.',
        );

      if (input.endDate < input.startDate) {
        throw unprocessable(
          'LEAVE_RANGE_INVALID',
          'endDate must be on or after startDate.',
        );
      }

      const schedule = await this.schedules.resolveSchedule(
        employee.id,
        input.startDate,
        tx,
      );
      if (!schedule) {
        throw unprocessable(
          'NO_SCHEDULE_FOR_DATE',
          'No shift assignment covers the start date.',
        );
      }
      const holidays = await this.holidayDatesInRange(
        tx,
        employee.officeId,
        input.startDate,
        input.endDate,
      );
      const days = countLeaveDays(
        input.startDate,
        input.endDate,
        schedule.workingDays,
        holidays,
      );
      if (days === 0) {
        throw unprocessable(
          'LEAVE_NO_WORKING_DAYS',
          'The selected range contains no working days.',
        );
      }

      const existing = (await tx.orm.public.LeaveRequest.where({
        employeeId: employee.id,
      }).all()) as LeaveRequestRow[];
      const overlapping = existing.some(
        (r) =>
          (r.status === 'pending' || r.status === 'approved') &&
          leaveRangesOverlap(
            { startDate: input.startDate, endDate: input.endDate },
            {
              startDate: toDateOnly(r.startDate),
              endDate: toDateOnly(r.endDate),
            },
          ),
      );
      if (overlapping) {
        throw unprocessable(
          'OVERLAP_DETECTED',
          'This range overlaps an existing leave request.',
        );
      }

      const entries = await tx.orm.public.LeaveLedger.where({
        employeeId: employee.id,
        leaveTypeId: input.leaveTypeId,
      }).all();
      if (sumLedgerEntries(entries) - days < 0) {
        throw unprocessable(
          'INSUFFICIENT_BALANCE',
          'Insufficient leave balance.',
        );
      }

      const created = await tx.orm.public.LeaveRequest.create({
        employeeId: employee.id,
        leaveTypeId: input.leaveTypeId,
        startDate: input.startDate,
        endDate: input.endDate,
        days,
        reason,
        status: 'pending',
      });
      return {
        request: mapLeaveRequest(created),
        event: {
          requestId: created.id,
          employeeId: employee.id,
          managerId: employee.managerId,
        } satisfies LeaveRequestedPayload,
      };
    });
    await this.emitQuiet('leave.requested', result.event);
    return result.request;
  }

  async listRequests(
    actor: AuthenticatedActor,
    query: ListLeaveRequestsQuery,
  ): Promise<PaginatedResult<unknown>> {
    const visible = await this.visibleEmployeeIds(actor);
    let rows: LeaveRequestRow[] = [];
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId)) {
        rows = (await this.prisma.db.orm.public.LeaveRequest.where({
          employeeId: query.employeeId,
        }).all()) as LeaveRequestRow[];
      }
    } else if (visible === null) {
      rows =
        (await this.prisma.db.orm.public.LeaveRequest.all()) as LeaveRequestRow[];
    } else {
      for (const id of visible) {
        rows.push(
          ...((await this.prisma.db.orm.public.LeaveRequest.where({
            employeeId: id,
          }).all()) as LeaveRequestRow[]),
        );
      }
    }
    if (query.status) rows = rows.filter((r) => r.status === query.status);
    if (query.leaveTypeId)
      rows = rows.filter((r) => r.leaveTypeId === query.leaveTypeId);
    rows.sort((a, b) =>
      toDateOnly(b.startDate).localeCompare(toDateOnly(a.startDate)),
    );
    const page = resolvePagination(query);
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapLeaveRequest), rows.length, page);
  }

  async getRequest(actor: AuthenticatedActor, id: string) {
    const row = (await this.prisma.db.orm.public.LeaveRequest.where({
      id,
    }).first()) as LeaveRequestRow | null;

    const employee = row
      ? await this.prisma.db.orm.public.Employee.where({
          id: row.employeeId,
        }).first()
      : null;

    if (
      !row ||
      !employee ||
      !isVisible(this.scopes.forActor(actor), employee)
    ) {
      throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    }

    return mapLeaveRequest(row);
  }

  async decide(
    actor: AuthenticatedActor,
    id: string,
    input: DecideLeaveRequestInput,
  ) {
    const peek = await this.prisma.db.orm.public.LeaveRequest.where({
      id,
    }).first();
    if (!peek)
      throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');

    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, peek.employeeId);
      const request = (await tx.orm.public.LeaveRequest.where({ id })
        .forUpdate()
        .first()) as LeaveRequestRow | null;
      if (!request)
        throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');

      const eligible =
        actor.employeeId !== request.employeeId &&
        (actor.role === 'hr' ||
          actor.role === 'super_admin' ||
          employee.managerId === actor.employeeId);
      if (!eligible) {
        throw new DomainException(
          'FORBIDDEN_LEAVE_DECISION',
          "Only the employee's current manager, HR, or a super admin may decide this request.",
          HttpStatus.FORBIDDEN,
        );
      }
      if (request.status !== 'pending') {
        throw conflict(
          'LEAVE_REQUEST_NOT_PENDING',
          'This request has already been decided.',
        );
      }
      await this.assertLeaveRangeNotInLockedPeriod(
        tx,
        toDateOnly(request.startDate),
        toDateOnly(request.endDate),
      );

      if (input.decision === 'reject') {
        const updated = required(
          await tx.orm.public.LeaveRequest.where({ id }).update({
            status: 'rejected',
            approverId: actor.employeeId,
            decidedAt: this.clock.now(),
            decisionNote: input.decisionNote ?? null,
          }),
          () => notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.'),
        );
        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'leave.rejected',
          entity: 'leave_request',
          entityId: id,
          before: { status: request.status },
          after: { status: 'rejected', approverId: actor.employeeId },
        });
        return {
          request: mapLeaveRequest(updated),
          event: null as LeaveApprovedPayload | null,
          rejection: {
            requestId: request.id,
            employeeId: employee.id,
          } satisfies LeaveRejectedPayload,
        };
      }

      // Approve: re-check balance INSIDE the tx — two pendings can both pass at
      // request time; only ledger truth at approval time may deduct (FR-LV-8).
      const entries = await tx.orm.public.LeaveLedger.where({
        employeeId: employee.id,
        leaveTypeId: request.leaveTypeId,
      }).all();
      if (sumLedgerEntries(entries) - request.days < 0) {
        throw unprocessable(
          'INSUFFICIENT_BALANCE',
          'Insufficient leave balance.',
        );
      }

      const updated = required(
        await tx.orm.public.LeaveRequest.where({ id }).update({
          status: 'approved',
          approverId: actor.employeeId,
          decidedAt: this.clock.now(),
          decisionNote: input.decisionNote ?? null,
        }),
        () => notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.'),
      );
      await tx.orm.public.LeaveLedger.create({
        employeeId: employee.id,
        leaveTypeId: request.leaveTypeId,
        deltaDays: -request.days,
        reason: 'request',
        requestId: request.id,
      });
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'leave.approved',
        entity: 'leave_request',
        entityId: id,
        before: { status: request.status },
        after: {
          status: 'approved',
          approverId: actor.employeeId,
          days: request.days,
        },
      });
      return {
        request: mapLeaveRequest(updated),
        event: {
          requestId: request.id,
          employeeId: employee.id,
          startDate: toDateOnly(request.startDate),
          endDate: toDateOnly(request.endDate),
        } satisfies LeaveApprovedPayload,
        rejection: null as LeaveRejectedPayload | null,
      };
    });

    if (result.event) await this.emitQuiet('leave.approved', result.event);
    if (result.rejection)
      await this.emitQuiet('leave.rejected', result.rejection);
    return result.request;
  }

  async cancel(actor: AuthenticatedActor, id: string) {
    const peek = await this.prisma.db.orm.public.LeaveRequest.where({
      id,
    }).first();
    if (!peek)
      throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    const peekEmployee = await this.prisma.db.orm.public.Employee.where({
      id: peek.employeeId,
    }).first();
    if (
      !peekEmployee ||
      !isVisible(this.scopes.forActor(actor), peekEmployee)
    ) {
      throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    }

    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, peek.employeeId);
      const request = (await tx.orm.public.LeaveRequest.where({ id })
        .forUpdate()
        .first()) as LeaveRequestRow | null;
      if (!request)
        throw notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');

      const isOwner = actor.employeeId === request.employeeId;
      if (!isOwner && actor.role !== 'hr' && actor.role !== 'super_admin') {
        throw new DomainException(
          'FORBIDDEN_LEAVE_CANCELLATION',
          'Only the requester, HR, or a super admin may cancel this request.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (request.status === 'rejected' || request.status === 'cancelled') {
        throw conflict(
          'LEAVE_REQUEST_NOT_CANCELLABLE',
          'This request cannot be cancelled.',
        );
      }
      await this.assertLeaveRangeNotInLockedPeriod(
        tx,
        toDateOnly(request.startDate),
        toDateOnly(request.endDate),
      );

      const wasApproved = request.status === 'approved';
      if (wasApproved) {
        const office = await tx.orm.public.Office.where({
          id: employee.officeId,
        }).first();
        const today = office
          ? DateTime.fromJSDate(this.clock.now(), {
              zone: office.timezone,
            }).toISODate()
          : null;
        if (!today || today >= toDateOnly(request.startDate)) {
          throw unprocessable(
            'CANCELLATION_OUT_OF_SCOPE',
            'Approved leave can only be cancelled before it starts.',
          );
        }
      }

      const updated = required(
        await tx.orm.public.LeaveRequest.where({ id }).update({
          status: 'cancelled',
        }),
        () => notFound('LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.'),
      );
      if (wasApproved) {
        await tx.orm.public.LeaveLedger.create({
          employeeId: employee.id,
          leaveTypeId: request.leaveTypeId,
          deltaDays: request.days,
          reason: 'reversal',
          requestId: request.id,
        });
      }
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'leave.cancelled',
        entity: 'leave_request',
        entityId: id,
        before: { status: request.status },
        after: { status: 'cancelled' },
      });
      return {
        request: mapLeaveRequest(updated),
        event: wasApproved
          ? ({
              requestId: request.id,
              employeeId: employee.id,
              startDate: toDateOnly(request.startDate),
              endDate: toDateOnly(request.endDate),
            } satisfies LeaveCancelledPayload)
          : null,
      };
    });

    if (result.event) await this.emitQuiet('leave.cancelled', result.event);
    return result.request;
  }

  async getBalance(
    actor: AuthenticatedActor,
    employeeId: string,
    query: LeaveBalanceQuery,
  ) {
    const employee = await this.prisma.db.orm.public.Employee.where({
      id: employeeId,
    }).first();

    if (!employee || !isVisible(this.scopes.forActor(actor), employee)) {
      throw notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    }

    const allTypes = (await this.prisma.db.orm.public.LeaveType.orderBy((t) =>
      t.name.asc(),
    ).all()) as LeaveTypeRow[];
    const entries = (await this.prisma.db.orm.public.LeaveLedger.where({
      employeeId,
    }).all()) as LeaveLedgerRow[];
    const entryTypeIds = new Set(entries.map((e) => e.leaveTypeId));
    const types = allTypes.filter((t) =>
      query.leaveTypeId
        ? t.id === query.leaveTypeId
        : t.active || entryTypeIds.has(t.id),
    );

    return leaveBalanceResponseSchema.parse({
      employeeId,
      balances: types.map((t) => {
        const mine = entries
          .filter((e) => e.leaveTypeId === t.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return {
          leaveTypeId: t.id,
          leaveTypeName: t.name,
          annualAllowance: t.annualAllowance,
          balance: sumLedgerEntries(mine),
          totalGranted: sumLedgerEntries(
            mine.filter((e) => e.reason === 'accrual'),
          ),
          totalUsed: -sumLedgerEntries(
            mine.filter((e) => e.reason === 'request'),
          ),
          totalReversed: sumLedgerEntries(
            mine.filter((e) => e.reason === 'reversal'),
          ),
          entries: mine.map(mapLedgerEntry),
        };
      }),
    });
  }

  private async leaveTypeOrThrow(id: string) {
    const row = await this.prisma.db.orm.public.LeaveType.where({ id }).first();
    if (!row) throw notFound('LEAVE_TYPE_NOT_FOUND', 'Leave type not found.');
    return row;
  }

  private async lockEmployee(tx: DbTransaction, employeeId: string) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId })
      .forUpdate()
      .first();
    if (!employee)
      throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async holidayDatesInRange(
    tx: DbTransaction,
    officeId: string,
    startDate: string,
    endDate: string,
  ): Promise<string[]> {
    const rows = await tx.orm.public.Holiday.where({ officeId }).all();
    return rows
      .map((r) => r.date)
      .filter((d) => d >= startDate && d <= endDate);
  }

  private async visibleEmployeeIds(
    actor: AuthenticatedActor,
  ): Promise<string[] | null> {
    const scope = this.scopes.forActor(actor);
    if (scope.kind === 'all') return null;
    if (scope.kind === 'self') return [scope.actorId];
    const reports = await this.prisma.db.orm.public.Employee.where({
      managerId: scope.actorId,
    }).all();
    return [scope.actorId, ...reports.map((r) => r.id)];
  }

  private async assertLeaveRangeNotInLockedPeriod(
    tx: DbTransaction,
    startDate: string,
    endDate: string,
  ): Promise<void> {
    const periods = await tx.orm.public.PayPeriod.all();
    const hit = periods.some(
      (p) =>
        (p.status === 'locked' || p.status === 'exported') &&
        leaveRangesOverlap(
          { startDate, endDate },
          { startDate: p.startDate, endDate: p.endDate },
        ),
    );
    if (hit) {
      throw conflict(
        'PERIOD_LOCKED',
        'This leave falls in a locked or exported pay period.',
      );
    }
  }

  private async emitQuiet(event: string, payload: unknown) {
    try {
      await this.events.emitAsync(event, payload);
    } catch (err) {
      this.logger.warn(
        `Failed to emit ${event}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
