import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm (24-hour)');

const workingDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .refine((v) => new Set(v).size === v.length, 'Duplicate working days');

export const createShiftTemplateSchema = z.strictObject({
  name: nameSchema,
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  crossesMidnight: z.boolean().default(false),
  graceMinutes: z.number().int().min(0).default(0),
  breakMinutes: z.number().int().min(0).default(0),
  workingDays: workingDaysSchema,
  active: z.boolean().default(true),
});

export const updateShiftTemplateSchema = createShiftTemplateSchema
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const createAssignmentSchema = z
  .strictObject({
    employeeId: uuidSchema,
    shiftTemplateId: uuidSchema,
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.nullable().optional(),
  })
  .refine(
    (v) => v.effectiveTo == null || v.effectiveTo >= v.effectiveFrom,
    'effectiveTo must be on or after effectiveFrom',
  );

export const updateAssignmentSchema = z
  .strictObject({
    shiftTemplateId: uuidSchema.optional(),
    effectiveFrom: isoDateSchema.optional(),
    effectiveTo: isoDateSchema.nullable().optional(),
  })
  .refine(nonEmptyPatch('Nothing to update.'))
  .refine(
    (v) =>
      v.effectiveFrom == null ||
      v.effectiveTo == null ||
      v.effectiveTo >= v.effectiveFrom,
    'effectiveTo must be on or after effectiveFrom',
  );

export const createHolidaySchema = z.strictObject({
  officeId: uuidSchema,
  date: isoDateSchema,
  name: nameSchema,
});

export const updateHolidaySchema = createHolidaySchema
  .omit({ officeId: true })
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const listShiftTemplatesQuerySchema = paginationQuerySchema;
export const listAssignmentsQuerySchema = paginationQuerySchema.extend({
  employeeId: uuidSchema.optional(),
});
export const listHolidaysQuerySchema = paginationQuerySchema.extend({
  officeId: uuidSchema.optional(),
});

export const shiftTemplateResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  crossesMidnight: z.boolean(),
  graceMinutes: z.number(),
  breakMinutes: z.number(),
  workingDays: z.array(z.number()),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const assignmentResponseSchema = z.object({
  id: uuidSchema,
  employeeId: uuidSchema,
  shiftTemplateId: uuidSchema,
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
  createdAt: z.string(),
});

export const holidayResponseSchema = z.object({
  id: uuidSchema,
  officeId: uuidSchema,
  date: z.string(),
  name: z.string(),
  createdAt: z.string(),
});

export type CreateShiftTemplateInput = z.infer<
  typeof createShiftTemplateSchema
>;
export type UpdateShiftTemplateInput = z.infer<
  typeof updateShiftTemplateSchema
>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;
export type ListAssignmentsQuery = z.infer<typeof listAssignmentsQuerySchema>;
export type ListHolidaysQuery = z.infer<typeof listHolidaysQuerySchema>;
export type ListShiftTemplatesQuery = z.infer<typeof listShiftTemplatesQuerySchema>;
