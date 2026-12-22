import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const CORRECTION_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;

export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export const correctionStatusSet = new Set(
  CORRECTION_STATUSES,
) satisfies ReadonlySet<CorrectionStatus>;

const CorrectionStatusSchema = z.enum(CORRECTION_STATUSES);

export const CORRECTION_DECISIONS = ['approve', 'reject'] as const;
export type CorrectionDecision = (typeof CORRECTION_DECISIONS)[number];

const DecidedStatusSchema = CorrectionStatusSchema.extract([
  'approved',
  'rejected',
]);
type DecidedStatus = z.infer<typeof DecidedStatusSchema>;

export const STATUS_BY_DECISION = {
  approve: 'approved',
  reject: 'rejected',
} as const satisfies Record<CorrectionDecision, DecidedStatus>;

export const createCorrectionRequestSchema = z
  .strictObject({
    workDate: isoDateSchema,
    proposedIn: z.iso.datetime().optional(),
    proposedOut: z.iso.datetime().optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine(
    (v) => v.proposedIn !== undefined || v.proposedOut !== undefined,
    'At least one of proposedIn/proposedOut is required',
  );

export const decideCorrectionRequestSchema = z.strictObject({
  decision: z.enum(CORRECTION_DECISIONS),
  decisionNote: z.string().trim().min(1).max(500).optional(),
});

export const listCorrectionRequestsQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  status: z.enum(CORRECTION_STATUSES).optional(),
});

export const correctionRequestResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  workDate: z.string(),
  proposedIn: z.string().nullable(),
  proposedOut: z.string().nullable(),
  reason: z.string(),
  status: z.enum(CORRECTION_STATUSES),
  approverId: uuidSchema.nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreateCorrectionRequestInput = z.infer<
  typeof createCorrectionRequestSchema
>;
export type DecideCorrectionRequestInput = z.infer<
  typeof decideCorrectionRequestSchema
>;
export type ListCorrectionRequestsQuery = z.infer<
  typeof listCorrectionRequestsQuerySchema
>;
