import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { emailSchema } from '../../common/schemas/email.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { ROLES } from '../../common/types/permissions.js';

function isValidTimezone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimezone, 'Invalid IANA timezone');

export const createOfficeSchema = z.strictObject({
  name: nameSchema,
  timezone: timezoneSchema,
});

export const updateOfficeSchema = createOfficeSchema
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const createEmployeeSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(8).max(128),
  employeeNo: z.string().trim().min(1).max(32),
  firstName: nameSchema,
  lastName: nameSchema,
  role: z.enum(ROLES).default('employee'),
  hireDate: isoDateSchema,
  officeId: uuidSchema,
  departmentId: uuidSchema.optional(),
  managerId: uuidSchema.nullable().optional(),
});

export const updateEmployeeSchema = z
  .strictObject({
    email: emailSchema.optional(),
    employeeNo: z.string().trim().min(1).max(32).optional(),
    firstName: nameSchema.optional(),
    lastName: nameSchema.optional(),
    role: z.enum(ROLES).optional(),
    hireDate: isoDateSchema.optional(),
    officeId: uuidSchema.optional(),
    departmentId: uuidSchema.nullable().optional(),
    managerId: uuidSchema.nullable().optional(),
  })
  .refine(nonEmptyPatch('Nothing to update'));

export const listEmployeesQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['active', 'inactive']).optional(),
  role: z.enum(ROLES).optional(),
  officeId: uuidSchema.optional(),
  departmentId: uuidSchema.optional(),
});

export const officeResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  timezone: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const employeeResponseSchema = z.object({
  id: uuidSchema,
  email: z.string(),
  employeeNo: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  role: z.enum(ROLES),
  status: z.enum(['active', 'inactive']),
  hireDate: z.string(),
  officeId: uuidSchema,
  departmentId: uuidSchema.nullable(),
  managerId: uuidSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreateOfficeInput = z.infer<typeof createOfficeSchema>;
export type UpdateOfficeInput = z.infer<typeof updateOfficeSchema>;
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type ListEmployeesQuery = z.infer<typeof listEmployeesQuerySchema>;
