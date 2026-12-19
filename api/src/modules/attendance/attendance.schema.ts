import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';

export const clockPunchSchema = z.strictObject({
  idempotencyKey: z.string().trim().min(1).max(100),
});

export const adjustmentSchema = z.strictObject({
  employeeId: uuidSchema,
  type: z.enum(['in', 'out']),
  occurredAt: z.iso.datetime(),
  workDate: isoDateSchema,
  reason: z.string().trim().min(1).max(500),
  idempotencyKey: z.string().trim().min(1).max(100),
});

export const listDaysQuerySchema = paginationQuerySchema
  .extend({
    employeeId: uuidSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine(
    (v) => v.from == null || v.to == null || v.from <= v.to,
    'from must be on or before to',
  );

export const listPunchesQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
  workDate: isoDateSchema.optional(),
});

export const shiftSnapshotResponseSchema = z.object({
  shiftTemplateId: uuidSchema,
  name: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  crossesMidnight: z.boolean(),
  graceMinutes: z.number(),
  breakMinutes: z.number(),
  timezone: z.string(),
});

export const punchResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  type: z.enum(['in', 'out']),
  occurredAt: z.string(),
  workDate: z.string(),
  source: z.enum(['web', 'adjustment', 'correction']),
  idempotencyKey: z.string(),
  reason: z.string().nullable(),
  adjustedById: uuidSchema.nullable(),
  createdAt: z.string(),
});

export const attendanceDayResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  workDate: z.string(),
  shift: shiftSnapshotResponseSchema,
  firstIn: z.string().nullable(),
  lastOut: z.string().nullable(),
  workedMinutes: z.number(),
  lateMinutes: z.number(),
  status: z.enum([
    'present',
    'late',
    'absent',
    'on_leave',
    'holiday',
    'incomplete',
  ]),
  locked: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const clockResponseSchema = z.object({
  punch: punchResponseSchema,
  day: attendanceDayResponseSchema,
});

export const currentResponseSchema = z.object({
  openPunch: punchResponseSchema.nullable(),
  day: attendanceDayResponseSchema.nullable(),
});

export type ClockPunchInput = z.infer<typeof clockPunchSchema>;
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
export type ListDaysQuery = z.infer<typeof listDaysQuerySchema>;
export type ListPunchesQuery = z.infer<typeof listPunchesQuerySchema>;
export type CurrentAttendance = z.infer<typeof currentResponseSchema>;
