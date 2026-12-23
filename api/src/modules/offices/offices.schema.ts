import z from 'zod';
import { nameSchema } from '../../common/schemas/name.schema.js';
import { nonEmptyPatch } from '../../common/schemas/non-empty-patch.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: value });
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
  .refine(isValidTimeZone, 'Invalid IANA timezone');

export const createOfficeSchema = z.strictObject({
  name: nameSchema,
  timezone: timezoneSchema,
});

export const updateOfficeSchema = createOfficeSchema
  .partial()
  .refine(nonEmptyPatch('At least one field must be provided for update'));

export const officeResponseSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  timezone: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CreateOfficeInput = z.infer<typeof createOfficeSchema>;
export type UpdateOfficeInput = z.infer<typeof updateOfficeSchema>;
