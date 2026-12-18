import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';
import argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { isUniqueViolation } from '../../common/utils/unique-violation.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import { ClockService } from '../../common/time/clock.service.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { ScopeService, type Scope } from '../access/scope.service.js';
import { AuditService, type DbTransaction } from '../audit/audit.service.js';
import { createsManagerCycle } from './domain/manager-cycle.js';
import {
  departmentResponseSchema,
  employeeResponseSchema,
  officeResponseSchema,
  type CreateDepartmentInput,
  type CreateEmployeeInput,
  type CreateOfficeInput,
  type ListDepartmentsQuery,
  type ListEmployeesQuery,
  type UpdateDepartmentInput,
  type UpdateEmployeeInput,
  type UpdateOfficeInput,
} from './employees.schema.js';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);
const unprocessable = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.UNPROCESSABLE_ENTITY);

@Injectable()
export class EmployeesService {
  private readonly logger = new Logger(EmployeesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopes: ScopeService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {}

  async listOffices(query: {
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    const total = await this.prisma.db.orm.public.Office.aggregate((a) => ({
      n: a.count(),
    }));
    const rows = await this.prisma.db.orm.public.Office.orderBy((o) =>
      o.name.asc(),
    )
      .limit(page.limit)
      .offset(page.offset)
      .all();

    return paginatedResult(rows.map(mapOffice), total.n, page);
  }

  async getOffice(id: string) {
    return mapOffice(await this.officeOrThrow(id));
  }

  async createOffice(input: CreateOfficeInput) {
    try {
      return mapOffice(
        await this.prisma.db.orm.public.Office.create({
          name: input.name,
          timezone: input.timezone,
        }),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'OFFICE_NAME_TAKEN',
        'An office with this name already exists.',
      );
    }
  }

  async updateOffice(id: string, input: UpdateOfficeInput) {
    await this.officeOrThrow(id);
    const patch: { name?: string; timezone?: string } = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.timezone !== undefined) patch.timezone = input.timezone;
    const updated = await this.prisma.db.orm.public.Office.where({ id }).update(
      patch,
    );

    try {
      return mapOffice(
        required(updated, () =>
          notFound('OFFICE_NOT_FOUND', 'Office not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'OFFICE_NAME_TAKEN',
        'An office with this name already exists.',
      );
    }
  }

  private async officeOrThrow(id: string) {
    const office = await this.prisma.db.orm.public.Office.first({ id });
    if (!office) throw notFound('OFFICE_NOT_FOUND', 'Office not found.');
    return office;
  }

  async listDepartments(
    query: ListDepartmentsQuery,
  ): Promise<PaginatedResult<unknown>> {
    const page = resolvePagination(query);
    let q = this.prisma.db.orm.public.Department;
    if (query.officeId) q = q.where({ officeId: query.officeId });
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((d) => d.name.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapDepartment), total.n, page);
  }

  async getDepartment(id: string) {
    return mapDepartment(await this.departmentOrThrow(id));
  }

  async createDepartment(input: CreateDepartmentInput) {
    await this.officeOrThrow(input.officeId);
    try {
      return mapDepartment(
        await this.prisma.db.orm.public.Department.create({
          name: input.name,
          officeId: input.officeId,
        }),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'DEPARTMENT_NAME_TAKEN',
        'A department with this name already exists in this office.',
      );
    }
  }

  async updateDepartment(id: string, input: UpdateDepartmentInput) {
    await this.departmentOrThrow(id);
    if (input.officeId) await this.officeOrThrow(input.officeId);
    const patch: { name?: string; officeId?: string } = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.officeId !== undefined) patch.officeId = input.officeId;
    const updated = await this.prisma.db.orm.public.Department.where({
      id,
    }).update(patch);

    try {
      return mapDepartment(
        required(updated, () =>
          notFound('DEPARTMENT_NOT_FOUND', 'Department not found.'),
        ),
      );
    } catch (err) {
      throw conflictOr(
        err,
        'DEPARTMENT_NAME_TAKEN',
        'A department with this name already exists in this office.',
      );
    }
  }

  private async departmentOrThrow(id: string) {
    const dept = await this.prisma.db.orm.public.Department.first({ id });
    if (!dept) throw notFound('DEPARTMENT_NOT_FOUND', 'Department not found.');
    return dept;
  }

  async listEmployees(
    actor: AuthenticatedActor,
    query: ListEmployeesQuery,
  ): Promise<PaginatedResult<unknown>> {
    const scope = this.scopes.forActor(actor);
    let q = this.prisma.db.orm.public.Employee;
    if (scope.kind === 'self') q = q.where({ id: scope.actorId });
    else if (scope.kind === 'team')
      q = q.where((e) =>
        or(e.id.eq(scope.actorId), e.managerId.eq(scope.actorId)),
      );
    if (query.status) q = q.where({ status: query.status });
    if (query.role) q = q.where({ role: query.role });
    if (query.officeId) q = q.where({ officeId: query.officeId });
    if (query.departmentId) q = q.where({ departmentId: query.departmentId });
    const page = resolvePagination(query);
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((e) => e.lastName.asc())
      .orderBy((e) => e.firstName.asc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapEmployee), total.n, page);
  }

  async getEmployee(actor: AuthenticatedActor, id: string) {
    const employee = await this.prisma.db.orm.public.Employee.first({ id });
    if (!employee || !isVisible(this.scopes.forActor(actor), employee)) {
      throw notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.'); // 404, not 403 — existence stays hidden (scenario 7)
    }
    return mapEmployee(employee);
  }

  async createEmployee(actor: AuthenticatedActor, input: CreateEmployeeInput) {
    await this.officeOrThrow(input.officeId);
    if (input.departmentId) {
      const dept = await this.prisma.db.orm.public.Department.first({
        id: input.departmentId,
      });
      if (!dept)
        throw unprocessable('DEPARTMENT_NOT_FOUND', 'Department not found.');
      if (dept.officeId !== input.officeId)
        throw unprocessable(
          'DEPARTMENT_OFFICE_MISMATCH',
          'Department does not belong to the given office.',
        );
    }
    if (input.managerId) {
      const mgr = await this.prisma.db.orm.public.Employee.first({
        id: input.managerId,
      });
      if (!mgr) throw unprocessable('MANAGER_NOT_FOUND', 'Manager not found.');
    }
    await this.assertEmailFree(input.email);
    await this.assertEmployeeNoFree(input.employeeNo);
    const passwordHash = await argon2.hash(input.password, ARGON_OPTIONS);
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const employee = await tx.orm.public.Employee.create({
          email: input.email,
          passwordHash,
          employeeNo: input.employeeNo,
          firstName: input.firstName,
          lastName: input.lastName,
          role: input.role,
          hireDate: input.hireDate,
          officeId: input.officeId,
          departmentId: input.departmentId ?? null,
          managerId: input.managerId ?? null,
        });
        await this.audit.record(tx, {
          actorId: actor.employeeId,
          action: 'employee.created',
          entity: 'employee',
          entityId: employee.id,
          after: {
            email: employee.email,
            employeeNo: employee.employeeNo,
            role: employee.role,
            officeId: employee.officeId,
            managerId: employee.managerId,
          },
        });
        return mapEmployee(employee);
      });
    } catch (err) {
      throw conflictOr(
        err,
        'EMPLOYEE_CONFLICT',
        'Email or employee number already in use.',
      );
    }
  }

  async updateEmployee(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateEmployeeInput,
  ) {
    return this.prisma.db
      .transaction(async (tx) => {
        const before = await tx.orm.public.Employee.where({ id })
          .forUpdate()
          .first();
        if (!before)
          throw notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.');

        const effectiveOfficeId = input.officeId ?? before.officeId;
        if (input.officeId) await this.officeOrThrowTx(tx, input.officeId);
        const effectiveDepartmentId =
          input.departmentId !== undefined
            ? input.departmentId
            : before.departmentId;
        if (effectiveDepartmentId) {
          const dept = await tx.orm.public.Department.first({
            id: effectiveDepartmentId,
          });
          if (!dept)
            throw unprocessable(
              'DEPARTMENT_NOT_FOUND',
              'Department not found.',
            );
          if (dept.officeId !== effectiveOfficeId)
            throw unprocessable(
              'DEPARTMENT_OFFICE_MISMATCH',
              'Department does not belong to the given office.',
            );
        }
        if (input.managerId) {
          if (input.managerId === id)
            throw unprocessable(
              'SELF_MANAGER',
              'An employee cannot be their own manager.',
            );
          const mgr = await tx.orm.public.Employee.first({
            id: input.managerId,
          });
          if (!mgr)
            throw unprocessable('MANAGER_NOT_FOUND', 'Manager not found.');
          const ancestors = await this.collectAncestors(tx, input.managerId);
          if (createsManagerCycle(id, ancestors))
            throw unprocessable(
              'MANAGER_CYCLE',
              'Assignment would create a management cycle.',
            );
        }
        if (input.email && input.email !== before.email)
          await this.assertEmailFree(input.email, id);
        if (input.employeeNo && input.employeeNo !== before.employeeNo)
          await this.assertEmployeeNoFree(input.employeeNo, id);

        const patch: {
          email?: string;
          employeeNo?: string;
          firstName?: string;
          lastName?: string;
          role?: CreateEmployeeInput['role'];
          hireDate?: string;
          officeId?: string;
          departmentId?: string | null;
          managerId?: string | null;
        } = {};
        if (input.email !== undefined) patch.email = input.email;
        if (input.employeeNo !== undefined) patch.employeeNo = input.employeeNo;
        if (input.firstName !== undefined) patch.firstName = input.firstName;
        if (input.lastName !== undefined) patch.lastName = input.lastName;
        if (input.role !== undefined) patch.role = input.role;
        if (input.hireDate !== undefined) patch.hireDate = input.hireDate;
        if (input.officeId !== undefined) patch.officeId = input.officeId;
        if (input.departmentId !== undefined)
          patch.departmentId = input.departmentId;
        if (input.managerId !== undefined) patch.managerId = input.managerId;

        const updated =
          Object.keys(patch).length === 0
            ? before
            : required(
                await tx.orm.public.Employee.where({ id }).update(patch),
                () => notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.'),
              );

        if (input.role !== undefined && input.role !== before.role) {
          await this.audit.record(tx, {
            actorId: actor.employeeId,
            action: 'employee.role_changed',
            entity: 'employee',
            entityId: id,
            before: { role: before.role },
            after: { role: input.role },
          });
        }
        if (
          input.managerId !== undefined &&
          input.managerId !== before.managerId
        ) {
          await this.audit.record(tx, {
            actorId: actor.employeeId,
            action: 'employee.manager_changed',
            entity: 'employee',
            entityId: id,
            before: { managerId: before.managerId },
            after: { managerId: input.managerId },
          });
        }
        return mapEmployee(updated);
      })
      .catch((err) => {
        throw conflictOr(
          err,
          'EMPLOYEE_CONFLICT',
          'Email or employee number already in use.',
        );
      });
  }

  async deactivateEmployee(actor: AuthenticatedActor, id: string) {
    return this.setStatus(actor, id, 'inactive');
  }

  async reactivateEmployee(actor: AuthenticatedActor, id: string) {
    return this.setStatus(actor, id, 'active');
  }

  private async setStatus(
    actor: AuthenticatedActor,
    id: string,
    status: 'active' | 'inactive',
  ) {
    return this.prisma.db.transaction(async (tx) => {
      const before = await tx.orm.public.Employee.where({ id })
        .forUpdate()
        .first();
      if (!before) throw notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.');
      if (before.status === status) return mapEmployee(before);
      const updated = required(
        await tx.orm.public.Employee.where({ id }).update({
          status,
        }),
        () => notFound('EMPLOYEE_NOT_FOUND', 'Employee not found.'),
      );

      if (status === 'inactive') {
        await tx.orm.public.RefreshToken.where({ employeeId: id })
          .where((t) => t.revokedAt.isNull())
          .updateAll({ revokedAt: this.clock.now() });
      }
      await this.audit.record(tx, {
        actorId: actor.employeeId,
        action: 'employee.status_changed',
        entity: 'employee',
        entityId: id,
        before: { status: before.status },
        after: { status },
      });
      this.logger.log(
        `Employee ${id} status ${before.status} -> ${status} by ${actor.employeeId}`,
      );
      return mapEmployee(updated);
    });
  }

  private async collectAncestors(
    tx: DbTransaction,
    startId: string,
  ): Promise<string[]> {
    const ancestors: string[] = [];
    let current: string | null = startId;
    const row = await tx.orm.public.Employee.first({ id: current });
    while (current && ancestors.length <= 100) {
      ancestors.push(current);
      current = row?.managerId ?? null;
    }
    return ancestors;
  }

  private async assertEmailFree(email: string, exceptId?: string) {
    const clash = await this.prisma.db.orm.public.Employee.where((e) =>
      exceptId ? and(e.email.eq(email), e.id.neq(exceptId)) : e.email.eq(email),
    ).first();
    if (clash)
      throw new DomainException(
        'EMAIL_TAKEN',
        'An employee with this email already exists.',
        HttpStatus.CONFLICT,
      );
  }

  private async assertEmployeeNoFree(employeeNo: string, exceptId?: string) {
    const clash = await this.prisma.db.orm.public.Employee.where((e) =>
      exceptId
        ? and(e.employeeNo.eq(employeeNo), e.id.neq(exceptId))
        : e.employeeNo.eq(employeeNo),
    ).first();
    if (clash)
      throw new DomainException(
        'EMPLOYEE_NO_TAKEN',
        'An employee with this employee number already exists.',
        HttpStatus.CONFLICT,
      );
  }

  private async officeOrThrowTx(tx: DbTransaction, id: string) {
    const office = await tx.orm.public.Office.first({ id });
    if (!office) throw unprocessable('OFFICE_NOT_FOUND', 'Office not found.');
  }
}

function mapOffice(row: {
  id: string;
  name: string;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return officeResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapDepartment(row: {
  id: string;
  name: string;
  officeId: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return departmentResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapEmployee(row: {
  id: string;
  email: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  hireDate: string;
  officeId: string;
  departmentId: string | null;
  managerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return employeeResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function isVisible(
  scope: Scope,
  e: { id: string; managerId: string | null },
): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'self') return e.id === scope.actorId;
  return e.id === scope.actorId || e.managerId === scope.actorId; // team = self + direct reports only (D-6)
}

function conflictOr(err: unknown, code: string, message: string): unknown {
  return isUniqueViolation(err)
    ? new DomainException(code, message, HttpStatus.CONFLICT)
    : err;
}

function required<T>(row: T | null | undefined, err: () => Error): T {
  if (row == null) throw err();
  return row;
}
