import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  conflictOr,
  notFound,
  required,
} from '../../common/errors/domain.exception.js';
import {
  paginatedResult,
  resolvePagination,
  type PaginatedResult,
} from '../../common/pagination/pagination.js';
import {
  officeResponseSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from './offices.schema.js';

@Injectable()
export class OfficesService {
  constructor(private readonly prisma: PrismaService) {}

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
    } catch (error) {
      throw conflictOr(
        error,
        'OFFICE_NAME_TAKEN',
        'An office with this name already exists',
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
          notFound('OFFICE_NOT_FOUND', 'Nothing to update, office not found.'),
        ),
      );
    } catch (error) {
      throw conflictOr(
        error,
        'OFFICE_NAME_TAKEN',
        'An office with this name already exists',
      );
    }
  }

  private async officeOrThrow(id: string) {
    const office = await this.prisma.db.orm.public.Office.first({ id });
    if (!office)
      throw notFound(
        'OFFICE_NOT_FOUND',
        'Nothing to update, office not found.',
      );
    return office;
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
