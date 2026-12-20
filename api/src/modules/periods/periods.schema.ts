import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const PERIOD_STATUSES = ['open', 'locked', 'exported'] as const;

export const createPeriodSchema = z
  .strictObject({
    startDate: isoDateSchema,
    endDate: isoDateSchema,
  })
  .refine(
    (v) => v.endDate >= v.startDate,
    'endDate must be on or after startDate',
  );

export const listPeriodsQuerySchema = paginationQuerySchema;

export const periodResponseSchema = z.object({
  id: uuidSchema,
  startDate: z.string(),
  endDate: z.string(),
  status: z.enum(PERIOD_STATUSES),
  lockedAt: z.string().nullable(),
  lockedById: uuidSchema.nullable(),
  exportedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreatePeriodInput = z.infer<typeof createPeriodSchema>;
export type ListPeriodsQuery = z.infer<typeof listPeriodsQuerySchema>;
export type PeriodResponse = z.infer<typeof periodResponseSchema>;
