import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const createDepartmentSchema = z.strictObject({
  name: nameSchema,
  officeId: uuidSchema,
});

export const updateDepartmentSchema = createDepartmentSchema
  .partial()
  .refine(nonEmptyPatch('Nothing to update'));

export const listDepartmentsQuerySchema = paginationQuerySchema.extend({
  officeId: uuidSchema.optional(),
});

export const departmentResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  officeId: uuidSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
export type ListDepartmentsQuery = z.infer<typeof listDepartmentsQuerySchema>;
