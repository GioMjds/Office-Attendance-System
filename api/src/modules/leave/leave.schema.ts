import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const LEAVE_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;
export const LEDGER_REASONS = [
  'accrual',
  'request',
  'reversal',
  'adjustment',
] as const;

export const createLeaveTypeSchema = z.strictObject({
  name: nameSchema,
  annualAllowance: z.number().int().min(0).default(0),
  isPaid: z.boolean().default(true),
  active: z.boolean().default(true),
});

export const updateLeaveTypeSchema = createLeaveTypeSchema
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const createLeaveRequestSchema = z
  .strictObject({
    leaveTypeId: uuidSchema,
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .refine(
    (v) => v.endDate >= v.startDate,
    'endDate must be on or after startDate',
  );

export const decideLeaveRequestSchema = z.strictObject({
  decision: z.enum(['approve', 'reject']),
  decisionNote: z.string().trim().min(1).max(500).optional(),
});

export const listLeaveRequestsQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  leaveTypeId: uuidSchema.optional(),
  status: z.enum(LEAVE_STATUSES).optional(),
});

export const listLeaveTypesQuerySchema = paginationQuerySchema;

export const leaveBalanceQuerySchema = z.object({
  leaveTypeId: uuidSchema.optional(),
});

export const grantYearlySchema = z.strictObject({
  year: z.number().int().min(2000).max(2100).optional(),
});

export const leaveTypeResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  annualAllowance: z.number(),
  isPaid: z.boolean(),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const leaveRequestResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  leaveTypeId: uuidSchema,
  startDate: z.string(),
  endDate: z.string(),
  days: z.number(),
  reason: z.string().nullable(),
  status: z.enum(LEAVE_STATUSES),
  approverId: uuidSchema.nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ledgerEntryResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  leaveTypeId: uuidSchema,
  deltaDays: z.number(),
  reason: z.enum(LEDGER_REASONS),
  requestId: uuidSchema.nullable(),
  grantYear: z.number().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});

export const leaveBalanceEntrySchema = z.object({
  leaveTypeId: uuidSchema,
  leaveTypeName: z.string(),
  annualAllowance: z.number(),
  balance: z.number(),
  totalGranted: z.number(),
  totalUsed: z.number(),
  totalReversed: z.number(),
  entries: z.array(ledgerEntryResponseSchema),
});

export const leaveBalanceResponseSchema = z.object({
  employeeId: uuidSchema,
  balances: z.array(leaveBalanceEntrySchema),
});

export type CreateLeaveTypeInput = z.infer<typeof createLeaveTypeSchema>;
export type UpdateLeaveTypeInput = z.infer<typeof updateLeaveTypeSchema>;
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;
export type DecideLeaveRequestInput = z.infer<typeof decideLeaveRequestSchema>;
export type ListLeaveRequestsQuery = z.infer<
  typeof listLeaveRequestsQuerySchema
>;
export type ListLeaveTypesQuery = z.infer<typeof listLeaveTypesQuerySchema>;
export type LeaveBalanceQuery = z.infer<typeof leaveBalanceQuerySchema>;
export type GrantYearlyInput = z.infer<typeof grantYearlySchema>;
