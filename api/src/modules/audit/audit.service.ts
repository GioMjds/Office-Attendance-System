import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  paginatedResult,
  resolvePagination,
} from '../../common/pagination/pagination.js';
import {
  auditLogResponseSchema,
  type AuditFilterInput,
} from './audit.schema.js';

export type DbTransaction = Parameters<
  Parameters<PrismaService['db']['transaction']>[0]
>[0];

export type AuditSnapshot = Record<string, string | number | boolean | null>;

export interface AuditRecordInput {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  before?: AuditSnapshot | null;
  after?: AuditSnapshot | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(tx: DbTransaction, input: AuditRecordInput) {
    return tx.orm.public.AuditLog.create({
      actorId: input.actorId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      before: input.before ?? null,
      after: input.after ?? null,
    });
  }

  async listLogs(query: AuditFilterInput) {
    let q = this.prisma.db.orm.public.AuditLog;
    if (query.actorId) {
      const actorId = query.actorId;
      q = q.where((a) => a.actorId.eq(actorId));
    }
    if (query.entity) {
      const entity = query.entity;
      q = q.where((a) => a.entity.eq(entity));
    }
    if (query.action) {
      const action = query.action;
      q = q.where((a) => a.action.eq(action));
    }
    if (query.from) {
      const from = new Date(`${query.from}T00:00:00.000Z`);
      q = q.where((a) => a.at.gte(from));
    }
    if (query.to) {
      const to = new Date(`${query.to}T23:59:59.999Z`);
      q = q.where((a) => a.at.lte(to));
    }

    const page = resolvePagination(query);
    const total = await q.aggregate((a) => ({ n: a.count() }));
    const rows = await q
      .orderBy((a) => a.at.desc())
      .orderBy((a) => a.id.desc())
      .limit(page.limit)
      .offset(page.offset)
      .all();
    return paginatedResult(rows.map(mapAuditLog), total.n, page);
  }
}

type AuditLogRecord = {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  at: Date;
};

function mapAuditLog(row: AuditLogRecord) {
  return auditLogResponseSchema.parse({
    ...row,
    at: row.at.toISOString(),
  });
}
