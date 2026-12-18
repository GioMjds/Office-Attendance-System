import { Injectable } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service.js';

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
}
