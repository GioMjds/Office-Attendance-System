import z from 'zod';

/**
 * Every environment variable the app reads, declared once. `validateEnv`
 * runs at boot (wired in `app.module.ts`); a missing/invalid value refuses
 * startup instead of failing later at first use. JWT secrets stay optional
 * until M2 wires auth — declaring them now keeps `.env.example` honest.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  JWT_ACCESS_SECRET: z.string().min(1).optional(),
  JWT_REFRESH_SECRET: z.string().min(1).optional(),
  JWT_ACCESS_TTL: z.string().min(1).default('15m'),
  JWT_REFRESH_TTL: z.string().min(1).default('7d'),
  APP_TIMEZONE_DEFAULT: z.string().min(1).default('Asia/Manila'),
  CORS_ORIGIN: z.string().min(1).optional(),
  TRUST_PROXY: z.string().default('false'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment variables:\n${parsed.error.toString()}`,
    );
  }
  return parsed.data;
}
