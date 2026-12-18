import z from "zod";
import { ROLES } from "../../common/types/permissions.js";

export const loginSchema = z.strictObject({
  email: z.email().transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
});

export const refreshTokenSchema = z.strictObject({
  refreshToken: z.string().min(1),
});

export const authEmployeeSchema = z.object({
  id: z.uuid(),
  email: z.email().transform((v) => v.toLowerCase()),
  firstName: z.string(),
  lastName: z.string(),
  role: z.enum(ROLES),
});

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number(),
  employee: authEmployeeSchema,
})

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshTokenSchema>;
export type TokenPair = z.infer<typeof tokenPairSchema>;
