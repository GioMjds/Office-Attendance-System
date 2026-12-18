import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';

export const uuidSchema = z.uuid();

const nameSchema = z.string().trim().min(1).max(120);
const nonEmptyPatch = (msg: string) => (v: object) =>
  Object.keys(v).length > 0 ? true : msg;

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
