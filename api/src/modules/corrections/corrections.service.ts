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
import {
  isoWeekdayOf,
  SchedulesService,
} from '../schedules/schedules.service.js';
import {
  correctionTimeError,
  deriveMissingSides,
  isWithinFilingWindow,
  type CorrectionPunchLike,
  type CorrectionTimeError,
} from './domain/correction-eligibility.js';
import { assertCorrectionDateUnlocked } from './domain/period-guard.js';
import type {
  CreateCorrectionRequestInput,
  DecideCorrectionRequestInput,
  ListCorrectionRequestsQuery,
} from './corrections.schema.js';
import type { CorrectionRequestRow } from './corrections.types.js';
import { isVisible, mapCorrectionRequest } from './corrections.utils.js';
import type {
  CorrectionApprovedPayload,
  CorrectionCancelledPayload,
  CorrectionRejectedPayload,
  CorrectionRequestedPayload,
} from './corrections.events.js';

interface LockedEmployee {
  readonly id: string;
  readonly officeId: string;
  readonly managerId: string | null;
}

const TIME_ERROR_MESSAGES = {
  FUTURE: 'Correction times cannot be in the future.',
  ORDER: 'The corrected out time must be after the in time.',
  SPAN_TOO_LONG: 'The corrected span cannot exceed 16 hours.',
} satisfies Record<CorrectionTimeError, string>;

@Injectable()
export class CorrectionsService {
  private readonly logger = new Logger(CorrectionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
    private readonly schedules: SchedulesService,
    private readonly clock: ClockService,
    private readonly events: EventEmitter2,
  ) {}

  async createRequest(
    actor: AuthenticatedActor,
    input: CreateCorrectionRequestInput,
  ) {
    const proposedIn = input.proposedIn ? new Date(input.proposedIn) : null;
    const proposedOut = input.proposedOut ? new Date(input.proposedOut) : null;
    try {
      const result = await this.prisma.db.transaction(async (tx) => {
        const employee = await this.lockEmployee(tx, actor.employeeId);
        const office = await this.officeOrThrow(tx, employee.officeId);

        const today = this.localToday(office.timezone);
        if (!isWithinFilingWindow(input.workDate, today)) {
          throw unprocessable(
            'CORRECTION_WINDOW_EXPIRED',
            'Corrections can only be filed for the last 14 days (today included).',
          );
        }

        await this.assertCorrectionEligible(
          tx,
          employee,
          office.timezone,
          input.workDate,
          proposedIn,
          proposedOut,
        );
        await assertCorrectionDateUnlocked(tx, employee.id, input.workDate);

        const created = await tx.orm.public.CorrectionRequest.create({
          employeeId: employee.id,
          workDate: input.workDate,
          proposedIn,
          proposedOut,
          reason: input.reason,
          status: 'pending',
        });
        return {
          request: mapCorrectionRequest(created as CorrectionRequestRow),
          event: {
            requestId: created.id,
            employeeId: employee.id,
            managerId: employee.managerId,
          } satisfies CorrectionRequestedPayload,
        };
      });
      await this.emitQuiet('correction.requested', result.event);
      return result.request;
    } catch (err) {
      throw conflictOr(
        err,
        'CORRECTION_PENDING_EXISTS',
        'A pending correction already exists for this date.',
      );
    }
  }

  async listRequests(
    actor: AuthenticatedActor,
    query: ListCorrectionRequestsQuery,
  ): Promise<PaginatedResult<unknown>> {
    const visible = await this.visibleEmployeeIds(actor);
    let rows = [] as CorrectionRequestRow[];
    if (query.employeeId) {
      if (visible === null || visible.includes(query.employeeId)) {
        rows = (await this.prisma.db.orm.public.CorrectionRequest.where({
          employeeId: query.employeeId,
        }).all()) satisfies CorrectionRequestRow[];
      }
    } else if (visible === null) {
      rows =
        (await this.prisma.db.orm.public.CorrectionRequest.all()) satisfies CorrectionRequestRow[];
    } else {
      for (const id of visible) {
        rows.push(
          ...((await this.prisma.db.orm.public.CorrectionRequest.where({
            employeeId: id,
          }).all()) satisfies CorrectionRequestRow[]),
        );
      }
    }
    if (query.status) rows = rows.filter((r) => r.status === query.status);
    rows.sort((a, b) =>
      toDateOnly(b.workDate).localeCompare(toDateOnly(a.workDate)),
    );
    const page = resolvePagination(query);
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapCorrectionRequest), rows.length, page);
  }

  async getRequest(actor: AuthenticatedActor, id: string) {
    const row = (await this.prisma.db.orm.public.CorrectionRequest.where({
      id,
    }).first()) satisfies CorrectionRequestRow | null;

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
      throw notFound(
        'CORRECTION_REQUEST_NOT_FOUND',
        'Correction request not found.',
      );
    }

    return mapCorrectionRequest(row);
  }

  async cancel(actor: AuthenticatedActor, id: string) {
    const peek = await this.prisma.db.orm.public.CorrectionRequest.where({
      id,
    }).first();
    if (!peek)
      throw notFound(
        'CORRECTION_REQUEST_NOT_FOUND',
        'Correction request not found.',
      );
    const peekEmployee = await this.prisma.db.orm.public.Employee.where({
      id: peek.employeeId,
    }).first();
    if (
      !peekEmployee ||
      !isVisible(this.scopes.forActor(actor), peekEmployee)
    ) {
      throw notFound(
        'CORRECTION_REQUEST_NOT_FOUND',
        'Correction request not found.',
      );
    }

    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, peek.employeeId);
      const request = (await tx.orm.public.CorrectionRequest.where({ id })
        .forUpdate()
        .first()) as CorrectionRequestRow | null;
      if (!request)
        throw notFound(
          'CORRECTION_REQUEST_NOT_FOUND',
          'Correction request not found.',
        );

      const isOwner = actor.employeeId === request.employeeId;
      if (!isOwner && actor.role !== 'hr' && actor.role !== 'super_admin') {
        throw new DomainException(
          'FORBIDDEN_CORRECTION_CANCELLATION',
          'Only the requester, HR, or a super admin may cancel this request.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (request.status !== 'pending') {
        throw conflict(
          'CORRECTION_REQUEST_NOT_PENDING',
          'Only a pending correction request can be cancelled.',
        );
      }
      await assertCorrectionDateUnlocked(
        tx,
        employee.id,
        toDateOnly(request.workDate),
      );

      const updated = required(
        await tx.orm.public.CorrectionRequest.where({ id }).update({
          status: 'cancelled',
        }),
        () =>
          notFound(
            'CORRECTION_REQUEST_NOT_FOUND',
            'Correction request not found.',
          ),
      );
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'correction.cancelled',
        entity: 'correction_request',
        entityId: id,
        before: { status: request.status },
        after: { status: 'cancelled' },
      });
      return {
        request: mapCorrectionRequest(updated as CorrectionRequestRow),
        event: {
          requestId: request.id,
          employeeId: employee.id,
        } satisfies CorrectionCancelledPayload,
      };
    });
    await this.emitQuiet('correction.cancelled', result.event);
    return result.request;
  }

  async decide(
    actor: AuthenticatedActor,
    id: string,
    input: DecideCorrectionRequestInput,
  ) {
    const peek = await this.prisma.db.orm.public.CorrectionRequest.where({
      id,
    }).first();
    if (!peek)
      throw notFound(
        'CORRECTION_REQUEST_NOT_FOUND',
        'Correction request not found.',
      );

    const result = await this.prisma.db.transaction(async (tx) => {
      const employee = await this.lockEmployee(tx, peek.employeeId);
      const request = (await tx.orm.public.CorrectionRequest.where({ id })
        .forUpdate()
        .first()) as CorrectionRequestRow | null;
      if (!request)
        throw notFound(
          'CORRECTION_REQUEST_NOT_FOUND',
          'Correction request not found.',
        );

      const eligible =
        actor.employeeId !== request.employeeId &&
        (actor.role === 'hr' ||
          actor.role === 'super_admin' ||
          employee.managerId === actor.employeeId);
      if (!eligible) {
        throw new DomainException(
          'FORBIDDEN_CORRECTION_DECISION',
          "Only the employee's current manager, HR, or a super admin may decide this request.",
          HttpStatus.FORBIDDEN,
        );
      }
      if (request.status !== 'pending') {
        throw conflict(
          'CORRECTION_REQUEST_NOT_PENDING',
          'Only a pending correction request can be decided.',
        );
      }

      const office = await this.officeOrThrow(tx, employee.officeId);
      await assertCorrectionDateUnlocked(
        tx,
        employee.id,
        toDateOnly(request.workDate),
      );
      await this.assertCorrectionEligible(
        tx,
        employee,
        office.timezone,
        toDateOnly(request.workDate),
        request.proposedIn,
        request.proposedOut,
      );

      if (input.decision === 'reject') {
        const updated = required(
          await tx.orm.public.CorrectionRequest.where({ id }).update({
            status: 'rejected',
            approverId: actor.employeeId,
            decidedAt: this.clock.now(),
            decisionNote: input.decisionNote ?? null,
          }),
          () =>
            notFound(
              'CORRECTION_REQUEST_NOT_FOUND',
              'Correction request not found.',
            ),
        );
        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'correction.rejected',
          entity: 'correction_request',
          entityId: id,
          before: { status: request.status },
          after: { status: 'rejected', approverId: actor.employeeId },
        });
        return {
          request: mapCorrectionRequest(updated as CorrectionRequestRow),
          event: null as CorrectionApprovedPayload | null,
          rejection: {
            requestId: request.id,
            employeeId: employee.id,
          } satisfies CorrectionRejectedPayload,
        };
      }

      const updated = required(
        await tx.orm.public.CorrectionRequest.where({ id }).update({
          status: 'approved',
          approverId: actor.employeeId,
          decidedAt: this.clock.now(),
          decisionNote: input.decisionNote ?? null,
        }),
        () =>
          notFound(
            'CORRECTION_REQUEST_NOT_FOUND',
            'Correction request not found.',
          ),
      );
      const sides = [
        ...(request.proposedIn
          ? [{ type: 'in' as const, at: request.proposedIn }]
          : []),
        ...(request.proposedOut
          ? [{ type: 'out' as const, at: request.proposedOut }]
          : []),
      ];
      for (const side of sides) {
        await tx.orm.public.Punch.create({
          employeeId: employee.id,
          type: side.type,
          occurredAt: side.at,
          workDate: toDateOnly(request.workDate),
          source: 'correction',
          idempotencyKey: `correction:${request.id}:${side.type}`,
          reason: request.reason,
          adjustedById: actor.employeeId,
        });
      }
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'correction.approved',
        entity: 'correction_request',
        entityId: id,
        before: { status: request.status },
        after: {
          status: 'approved',
          approverId: actor.employeeId,
          proposedIn: request.proposedIn?.toISOString() ?? null,
          proposedOut: request.proposedOut?.toISOString() ?? null,
        },
      });
      return {
        request: mapCorrectionRequest(updated as CorrectionRequestRow),
        event: {
          requestId: request.id,
          employeeId: employee.id,
          workDate: toDateOnly(request.workDate),
        } satisfies CorrectionApprovedPayload,
        rejection: null as CorrectionRejectedPayload | null,
      };
    });

    if (result.event) await this.emitQuiet('correction.approved', result.event);
    if (result.rejection)
      await this.emitQuiet('correction.rejected', result.rejection);
    return result.request;
  }

  private async assertCorrectionEligible(
    tx: DbTransaction,
    employee: LockedEmployee,
    officeTimezone: string,
    workDate: string,
    proposedIn: Date | null,
    proposedOut: Date | null,
  ): Promise<void> {
    const schedule = await this.schedules.resolveSchedule(
      employee.id,
      workDate,
      tx,
    );
    const existingDay = await tx.orm.public.AttendanceDay.where({
      employeeId: employee.id,
      workDate,
    }).first();

    const scheduled =
      schedule !== null &&
      schedule.workingDays.includes(isoWeekdayOf(workDate));
    if (!scheduled && !existingDay) {
      throw unprocessable(
        'NO_SCHEDULE_FOR_DATE',
        'No shift assignment covers this date for the employee.',
      );
    }

    if (await this.schedules.isHoliday(employee.officeId, workDate, tx)) {
      throw unprocessable(
        'CORRECTION_DAY_INELIGIBLE',
        'Corrections cannot be filed for a holiday.',
      );
    }

    const leaveRows = await tx.orm.public.LeaveRequest.where({
      employeeId: employee.id,
    }).all();
    const onLeave = leaveRows.some(
      (r) =>
        r.status === 'approved' &&
        toDateOnly(r.startDate) <= workDate &&
        workDate <= toDateOnly(r.endDate),
    );
    if (onLeave) {
      throw unprocessable(
        'CORRECTION_DAY_INELIGIBLE',
        'Corrections cannot be filed for a day covered by approved leave.',
      );
    }

    if (
      existingDay &&
      existingDay.status !== 'absent' &&
      existingDay.status !== 'incomplete'
    ) {
      throw unprocessable(
        'CORRECTION_DAY_INELIGIBLE',
        'This day cannot be corrected in its current state.',
      );
    }

    const punchRows = await tx.orm.public.Punch.where({
      employeeId: employee.id,
      workDate,
    })
      .orderBy((p) => p.occurredAt.asc())
      .orderBy((p) => p.createdAt.asc())
      .all();
    const punches = punchRows.map((p) => ({
      type: p.type as 'in' | 'out',
      occurredAt: p.occurredAt,
    })) satisfies CorrectionPunchLike[];
    const missing = deriveMissingSides(punches);

    if (proposedIn && !missing.includes('in')) {
      throw unprocessable(
        'CORRECTION_SIDE_NOT_MISSING',
        'This day already has an in punch.',
      );
    }
    if (proposedOut && !missing.includes('out')) {
      throw unprocessable(
        'CORRECTION_SIDE_NOT_MISSING',
        'This day already has an out punch.',
      );
    }
    if (!proposedIn && missing.includes('in')) {
      throw unprocessable(
        'CORRECTION_SIDE_REQUIRED',
        'An in punch must be proposed for this date.',
      );
    }
    if (!proposedOut && missing.includes('out')) {
      throw unprocessable(
        'CORRECTION_SIDE_REQUIRED',
        'An out punch must be proposed for this date.',
      );
    }

    const firstInPunch = punches.find((p) => p.type === 'in');
    const lastOutPunch = punches.filter((p) => p.type === 'out').at(-1);
    const effectiveIn = proposedIn ?? firstInPunch?.occurredAt ?? null;
    const effectiveOut = proposedOut ?? lastOutPunch?.occurredAt ?? null;
    if (!effectiveIn || !effectiveOut) {
      throw unprocessable(
        'CORRECTION_TIME_INVALID',
        'Could not determine the effective in/out pair for this date.',
      );
    }
    const timeError = correctionTimeError(
      effectiveIn,
      effectiveOut,
      this.clock.now(),
    );
    if (timeError) {
      throw unprocessable(
        'CORRECTION_TIME_INVALID',
        TIME_ERROR_MESSAGES[timeError],
      );
    }

    const shift = existingDay?.shift as
      { crossesMidnight?: boolean } | undefined;
    const crossesMidnight =
      schedule?.crossesMidnight ?? shift?.crossesMidnight ?? false;
    const localDateOf = (d: Date) =>
      DateTime.fromJSDate(d, { zone: officeTimezone }).toISODate();

    if (proposedIn && localDateOf(proposedIn) !== workDate) {
      throw unprocessable(
        'CORRECTION_TIME_INVALID',
        'The proposed in time must fall on the correction date.',
      );
    }
    if (proposedOut) {
      const outDate = localDateOf(proposedOut);
      const nextDay = DateTime.fromISO(workDate, {
        zone: officeTimezone,
      })
        .plus({ days: 1 })
        .toISODate();
      if (outDate !== workDate && !(crossesMidnight && outDate === nextDay)) {
        throw unprocessable(
          'CORRECTION_TIME_INVALID',
          'The proposed out time must fall on the correction date.',
        );
      }
    }
  }

  private async lockEmployee(tx: DbTransaction, employeeId: string) {
    const employee = await tx.orm.public.Employee.where({ id: employeeId })
      .forUpdate()
      .first();
    if (!employee)
      throw unprocessable('EMPLOYEE_NOT_FOUND', 'Employee not found.');
    return employee;
  }

  private async officeOrThrow(tx: DbTransaction, officeId: string) {
    const office = await tx.orm.public.Office.where({ id: officeId }).first();
    if (!office) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
    return office;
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

  private async emitQuiet(event: string, payload: unknown) {
    try {
      await this.events.emitAsync(event, payload);
    } catch (error) {
      this.logger.warn(
        `Failed to emit ${event}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private localToday(timezone: string): string {
    const today = DateTime.fromJSDate(this.clock.now(), {
      zone: timezone,
    }).toISODate();
    if (!today)
      throw unprocessable(
        'INVALID_TIMEZONE',
        'Could not determine the current date.',
      );
    return today;
  }
}
