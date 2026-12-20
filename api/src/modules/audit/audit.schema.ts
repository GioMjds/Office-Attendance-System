import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const auditFilterSchema = paginationQuerySchema
  .extend({
    actorId: uuidSchema.optional(),
    entity: z.string().trim().min(1).max(100).optional(),
    action: z.string().trim().min(1).max(100).optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine(
    (v) => !v.from || !v.to || v.from <= v.to,
    'from must be on or before to',
  );

export const auditLogResponseSchema = z.object({
  id: uuidSchema,
  actorId: uuidSchema.nullable(),
  action: z.string(),
  entity: z.string(),
  entityId: uuidSchema,
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  at: z.string(), // ISO datetime
});

export type AuditFilterInput = z.infer<typeof auditFilterSchema>;
export type AuditLogResponse = z.infer<typeof auditLogResponseSchema>;
