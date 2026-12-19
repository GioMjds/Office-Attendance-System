import z from 'zod';
import { ROLES } from '../../common/types/permissions.js';
import { emailSchema } from '../../common/schemas/email.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const authEmployeeSchema = z.object({
  id: uuidSchema,
  email: emailSchema,
  firstName: z.string(),
  lastName: z.string(),
  role: z.enum(ROLES),
});

// Public response body. The refresh token never appears here: it travels
// only in the httpOnly cookie (see refresh-cookie.ts).
export const tokenPairSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number(),
  employee: authEmployeeSchema,
});

// Internal shape handed from AuthService to AuthController, which strips
// the refresh fields into the Set-Cookie header before responding.
export const issuedTokenPairSchema = tokenPairSchema.extend({
  refreshToken: z.string(),
  refreshExpiresIn: z.number(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type TokenPair = z.infer<typeof tokenPairSchema>;
export type IssuedTokenPair = z.infer<typeof issuedTokenPairSchema>;
