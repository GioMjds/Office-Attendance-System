import 'dotenv/config';
import { Test } from '@nestjs/testing';
import {
  RequestMethod,
  StandardSchemaValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import request from 'supertest';
import argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import { createHmac } from 'node:crypto';
import { assertTestDatabaseUrl, resetTestDatabase } from './test-database.js';
import { ClockService } from '../../src/common/time/clock.service.js';

// ⚠️ NO static value imports from src/ in this file: anything reaching
// prisma/db.ts would capture DATABASE_URL at import time (the dev URL),
// before createTestApp() can point it at the test database. Type-only
// imports are fine; runtime src/ imports must stay dynamic (below).

export const TEST_PASSWORD = 'TestPass123!';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export interface FakeClock {
  now(): Date;
  set(iso: string): void;
}

export function createFakeClock(initialIso: string): FakeClock {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current.getTime()),
    set: (iso: string) => {
      current = new Date(iso);
    },
  };
}

export async function createTestApp(
  clock?: FakeClock,
  options?: { relaxThrottler?: boolean },
): Promise<NestNodeApplication> {
  const testUrl =
    process.env['TEST_DATABASE_URL'] ??
    'postgresql://oas:oas@localhost:5433/oas_test';
  assertTestDatabaseUrl(testUrl);
  process.env['DATABASE_URL'] = testUrl;
  process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-for-ci-min-32-chars';
  process.env['JWT_REFRESH_SECRET'] ??=
    'test-refresh-secret-for-ci-min-32-chars';

  await resetTestDatabase(testUrl);

  const { AppModule } = await import('../../src/app.module.js');
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (clock) builder.overrideProvider(ClockService).useValue(clock);
  // Bulk-fixture suites (full-month scenario punches one route hundreds of
  // times) raise the default throttler limit via its options token
  // ('THROTTLER:MODULE_OPTIONS'); per-route @Throttle limits (login) still
  // apply, and every other suite runs under production limits. Note:
  // overrideGuard cannot intercept the APP_GUARD-registered ThrottlerGuard.
  if (options?.relaxThrottler)
    builder
      .overrideProvider('THROTTLER:MODULE_OPTIONS')
      .useValue([{ ttl: 60_000, limit: 1_000_000 }]);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(
    new NodeAdapter(),
  );
  // Mirror main.ts: global validation pipe, `api` prefix, URI versioning.
  // Guards and the AllExceptionsFilter come from AppModule itself.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.use(cookieParser()); // mirror main.ts
  await app.init();
  return app;
}

export interface SeededPerson {
  id: string;
  email: string;
}

export interface SeededPeople {
  officeId: string;
  deptAId: string;
  deptBId: string;
  users: Record<
    'hr' | 'mgrA' | 'mgrB' | 'empA1' | 'empA2' | 'empB1' | 'payroll' | 'super',
    SeededPerson
  >;
}

/**
 * Seeds one office, two departments and a small org chart:
 * hr <- mgrA <- empA1, empA2 ; hr <- mgrB <- empB1 ; payroll (no reports).
 * All users share TEST_PASSWORD.
 */
export async function seedPeople(
  app: NestNodeApplication,
): Promise<SeededPeople> {
  const { PrismaService } =
    await import('../../src/database/prisma.service.js');
  const db = app.get(PrismaService).db;
  const passwordHash = await argon2.hash(TEST_PASSWORD, ARGON_OPTIONS);

  const office = await db.orm.public.Office.create({
    name: 'Test HQ',
    timezone: 'Asia/Manila',
  });
  const deptA = await db.orm.public.Department.create({
    name: 'Engineering',
    officeId: office.id,
  });
  const deptB = await db.orm.public.Department.create({
    name: 'Operations',
    officeId: office.id,
  });

  const mk = async (
    email: string,
    employeeNo: string,
    role: 'hr' | 'super_admin' | 'manager' | 'employee' | 'payroll',
    managerId: string | null,
  ) =>
    db.orm.public.Employee.create({
      email,
      passwordHash,
      employeeNo,
      firstName: 'Test',
      lastName: employeeNo,
      role,
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: deptA.id,
      managerId,
    });

  const hr = await mk('hr@test.local', 'HR-1', 'hr', null);
  const mgrA = await mk('mgr-a@test.local', 'MGR-A', 'manager', hr.id);
  const mgrB = await mk('mgr-b@test.local', 'MGR-B', 'manager', hr.id);
  const empA1 = await mk('emp-a1@test.local', 'EMP-A1', 'employee', mgrA.id);
  const empA2 = await mk('emp-a2@test.local', 'EMP-A2', 'employee', mgrA.id);
  const empB1 = await mk('emp-b1@test.local', 'EMP-B1', 'employee', mgrB.id);
  const payroll = await mk('payroll@test.local', 'PAY-1', 'payroll', null);
  const superAdmin = await mk(
    'super@test.local',
    'SUPER-1',
    'super_admin',
    null,
  );

  const pack = (u: SeededPerson): SeededPerson => ({
    id: u.id,
    email: u.email,
  });
  return {
    officeId: office.id,
    deptAId: deptA.id,
    deptBId: deptB.id,
    users: {
      hr: pack(hr),
      mgrA: pack(mgrA),
      mgrB: pack(mgrB),
      empA1: pack(empA1),
      empA2: pack(empA2),
      empB1: pack(empB1),
      payroll: pack(payroll),
      super: pack(superAdmin),
    },
  };
}

export interface TokenPairBody {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  employee: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
  };
}

/**
 * loginAs() result: the response body spread flat (for the suites that only
 * need `accessToken`), plus the raw body, the raw Set-Cookie headers, and
 * the refresh token extracted from the httpOnly cookie — the refresh token
 * is never in the body.
 */
export interface LoginTokens extends TokenPairBody {
  body: TokenPairBody;
  refreshToken: string;
  setCookie: string[] | undefined;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf-8').toString('base64url');
}

/**
 * Mint a real access token for a seeded employee without spending the
 * 5/min login throttle (suites needing >5 actors cannot loginAs everyone).
 * The JWT strategy reloads the employee from the database on every request
 * and only requires `sub` + `type: 'access'`, so a correctly signed token
 * is indistinguishable from a login-issued one. Call after createTestApp()
 * (it sets JWT_ACCESS_SECRET).
 */
export function mintAccessToken(
  employeeId: string,
  role: string,
): TokenPairBody {
  const secret =
    process.env['JWT_ACCESS_SECRET'] ??
    'test-access-secret-for-ci-min-32-chars';
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlJson({ alg: 'HS256', typ: 'JWT' });
  const payload = base64UrlJson({
    sub: employeeId,
    role,
    type: 'access',
    iat: now,
    exp: now + 3600,
  });
  const signature = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return {
    accessToken: `${header}.${payload}.${signature}`,
    tokenType: 'Bearer',
    expiresIn: 3600,
    employee: {
      id: employeeId,
      email: '',
      firstName: '',
      lastName: '',
      role,
    },
  };
}

/** Extract the refreshToken value from Set-Cookie header(s), if present. */
export function refreshTokenFromSetCookie(
  setCookie: string[] | string | undefined,
): string | undefined {
  if (!setCookie) return undefined;
  const lines = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const line of lines) {
    const first = line.split(';')[0] ?? '';
    const eq = first.indexOf('=');
    if (eq === -1) continue;
    if (first.slice(0, eq).trim() !== 'refreshToken') continue;
    const value = first.slice(eq + 1).trim();
    if (!value) return undefined;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

/** `Cookie` header value carrying a refresh token. */
export function refreshCookieHeader(refreshToken: string): string {
  return `refreshToken=${refreshToken}`;
}

/** POST /auth/login and return the token pair (asserts 200). Counts toward the 5/min login throttle — reuse tokens across a suite. */
export async function loginAs(
  app: NestNodeApplication,
  email: string,
  password: string = TEST_PASSWORD,
): Promise<LoginTokens> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);
  const body = res.body as TokenPairBody;
  const setCookie = res.headers['set-cookie'];
  const refreshToken = refreshTokenFromSetCookie(setCookie);
  if (!refreshToken) throw new Error('login did not set a refreshToken cookie');
  return { ...body, body, refreshToken, setCookie };
}
