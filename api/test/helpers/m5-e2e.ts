import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import type { TokenPairBody } from './create-test-app.js';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const http = (app: NestNodeApplication) => request(app.getHttpServer());

export const bearer = (t: TokenPairBody) => ({
  Authorization: `Bearer ${t.accessToken}`,
});

export async function createPeriod(
  app: NestNodeApplication,
  hr: TokenPairBody,
  startDate: string,
  endDate: string,
) {
  const res = await http(app)
    .post('/api/v1/periods')
    .set(bearer(hr))
    .send({ startDate, endDate })
    .expect(201);
  return res.body as { id: string; startDate: string; endDate: string; status: string };
}

export async function lockPeriod(
  app: NestNodeApplication,
  hr: TokenPairBody,
  periodId: string,
) {
  const res = await http(app)
    .post(`/api/v1/periods/${periodId}/lock`)
    .set(bearer(hr))
    .expect(200);
  return res.body;
}

export async function unlockPeriod(
  app: NestNodeApplication,
  hr: TokenPairBody,
  periodId: string,
) {
  const res = await http(app)
    .post(`/api/v1/periods/${periodId}/unlock`)
    .set(bearer(hr))
    .expect(200);
  return res.body;
}

export async function exportPeriod(
  app: NestNodeApplication,
  actor: TokenPairBody,
  periodId: string,
) {
  const res = await http(app)
    .post(`/api/v1/periods/${periodId}/export`)
    .set(bearer(actor))
    .expect(200);
  return res;
}

export async function getPeriod(
  app: NestNodeApplication,
  actor: TokenPairBody,
  periodId: string,
) {
  const res = await http(app)
    .get(`/api/v1/periods/${periodId}`)
    .set(bearer(actor))
    .expect(200);
  return res.body;
}

export async function getDb(app: NestNodeApplication) {
  const { PrismaService } = await import('../../src/database/prisma.service.js');
  return app.get(PrismaService).db;
}

/** A scheduled employee's day with an open session (blocker: open_session). */
export async function seedOpenSession(
  app: NestNodeApplication,
  employeeId: string,
  workDate: string,
) {
  const db = await getDb(app);
  await db.orm.public.Punch.create({
    employeeId,
    type: 'in',
    occurredAt: new Date(`${workDate}T01:00:00Z`),
    workDate,
    source: 'web',
    idempotencyKey: `seed-open-${employeeId}-${workDate}`,
  });
}

/** An AttendanceDay with a valid shift snapshot; `status` defaults to 'present'. */
export async function seedAttendanceDay(
  app: NestNodeApplication,
  employeeId: string,
  workDate: string,
  status: 'present' | 'late' | 'absent' | 'on_leave' | 'holiday' | 'incomplete' = 'present',
  workedMinutes: number = 0,
) {
  const db = await getDb(app);
  return db.orm.public.AttendanceDay.create({
    employeeId,
    workDate,
    shift: {
      shiftTemplateId: '00000000-0000-0000-0000-000000000000',
      name: 'Seed',
      startTime: '09:00',
      endTime: '18:00',
      crossesMidnight: false,
      graceMinutes: 10,
      breakMinutes: 60,
      timezone: 'Asia/Manila',
    },
    status,
    workedMinutes,
  });
}

/** An incomplete AttendanceDay (blocker: incomplete_day). */
export async function seedIncompleteDay(
  app: NestNodeApplication,
  employeeId: string,
  workDate: string,
) {
  return seedAttendanceDay(app, employeeId, workDate, 'incomplete');
}

/** A pending leave request overlapping a period (blocker: pending_leave). */
export async function seedPendingLeave(
  app: NestNodeApplication,
  employeeId: string,
  leaveTypeId: string,
  startDate: string,
  endDate: string,
  days = 1,
) {
  const db = await getDb(app);
  return db.orm.public.LeaveRequest.create({
    employeeId,
    leaveTypeId,
    startDate,
    endDate,
    days,
    status: 'pending',
  });
}

export function readFixture(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf-8');
}

/** Byte-for-byte comparison against test/fixtures/period-export.csv. */
export function expectCsvFixture(actual: string, fixture = 'test/fixtures/period-export.csv') {
  expect(actual).toBe(readFixture(fixture));
}
