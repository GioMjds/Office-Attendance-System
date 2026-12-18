import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { isUniqueViolation } from '../../common/utils/unique-violation.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import {
  departmentResponseSchema,
  type CreateDepartmentInput,
  type ListDepartmentsQuery,
  type UpdateDepartmentInput,
} from './departments.schema.js';

const notFound = (code: string, msg: string) =>
  new DomainException(code, msg, HttpStatus.NOT_FOUND);

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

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

  private async officeOrThrow(id: string) {
    const office = await this.prisma.db.orm.public.Office.first({ id });
    if (!office) throw notFound('OFFICE_NOT_FOUND', 'Office not found.');
    return office;
  }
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

function conflictOr(err: unknown, code: string, message: string): unknown {
  return isUniqueViolation(err)
    ? new DomainException(code, message, HttpStatus.CONFLICT)
    : err;
}

function required<T>(row: T | null | undefined, err: () => Error): T {
  if (row == null) throw err();
  return row;
}
