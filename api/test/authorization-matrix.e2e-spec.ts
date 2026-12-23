import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  createFakeClock,
  createTestApp,
  mintAccessToken,
  seedPeople,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';
import {
  bearer,
  createPeriod,
  getDb,
  http,
  lockPeriod,
  seedAttendanceDay,
  seedPendingLeave,
} from './helpers/m5-e2e.js';

type PersonaName =
  | 'employeeSelf'
  | 'employeeStranger'
  | 'managerReport'
  | 'managerStranger'
  | 'hrAll'
  | 'payrollView'
  | 'superAll'
  | 'anonymous';

interface Persona {
  name: PersonaName;
  token?: TokenPairBody;
  targetId: string;
}

interface MatrixCtx {
  fakeId: string;
  officeId: string;
  deptAId: string;
  leaveTypeId: string;
  selfId: string;
  strangerId: string;
  reqReadSelf: string;
  reqReadStranger: string;
  reqDecide: Record<string, string>;
  reqCancel: Record<string, string>;
  corrReadSelf: string;
  corrReadStranger: string;
  corrDecide: Record<string, string>;
  corrCancel: Record<string, string>;
  openPeriodId: string;
  lockedPeriodId: string;
}

interface MatrixRow {
  key: string;
  variant?: string;
  send: (
    ctx: MatrixCtx,
    persona: Persona,
  ) => { method: 'GET' | 'POST' | 'PATCH'; path: string; body?: unknown };
  expect: Partial<Record<PersonaName, number | number[]>>;
}

const DENIED = 403;

const hrSuperOnly = (allowed: number): MatrixRow['expect'] => ({
  employeeSelf: DENIED,
  employeeStranger: DENIED,
  managerReport: DENIED,
  managerStranger: DENIED,
  hrAll: allowed,
  payrollView: DENIED,
  superAll: allowed,
});

const staffOnly = (allowed: number): MatrixRow['expect'] => ({
  employeeSelf: allowed,
  employeeStranger: allowed,
  managerReport: allowed,
  managerStranger: allowed,
  hrAll: allowed,
  payrollView: DENIED,
  superAll: allowed,
});

const scopedRead = (allowed: number, hidden: number): MatrixRow['expect'] => ({
  employeeSelf: allowed,
  employeeStranger: hidden,
  managerReport: allowed,
  managerStranger: hidden,
  hrAll: allowed,
  payrollView: hidden,
  superAll: allowed,
});

const allAuthenticated = (status: number): MatrixRow['expect'] => ({
  employeeSelf: status,
  employeeStranger: status,
  managerReport: status,
  managerStranger: status,
  hrAll: status,
  payrollView: status,
  superAll: status,
});

const P = '/api/v1';

const MATRIX: MatrixRow[] = [
  {
    key: 'POST /auth/login',
    send: (_ctx, _persona) => ({
      method: 'POST',
      path: `${P}/auth/login`,
      body: { email: 'hr@test.local', password: 'not-the-password' },
    }),
    expect: { anonymous: 401 },
  },
  {
    key: 'POST /auth/refresh',
    send: () => ({ method: 'POST', path: `${P}/auth/refresh` }),
    expect: { anonymous: 401 },
  },
  {
    key: 'POST /auth/logout',
    send: () => ({ method: 'POST', path: `${P}/auth/logout` }),
    expect: { anonymous: 200 },
  },
  {
    key: 'GET /auth/me',
    send: () => ({ method: 'GET', path: `${P}/auth/me` }),
    expect: allAuthenticated(200),
  },

  {
    key: 'GET /employees',
    send: () => ({ method: 'GET', path: `${P}/employees` }),
    expect: allAuthenticated(200),
  },
  {
    key: 'GET /employees/:id',
    send: (ctx, persona) => ({
      method: 'GET',
      path: `${P}/employees/${persona.targetId}`,
    }),
    expect: scopedRead(200, 404),
  },
  {
    key: 'POST /employees',
    send: () => ({ method: 'POST', path: `${P}/employees`, body: {} }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /employees/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/employees/${ctx.fakeId}`,
      body: { firstName: 'Matrix' },
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /employees/:id/deactivate',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/employees/${ctx.fakeId}/deactivate`,
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /employees/:id/reactivate',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/employees/${ctx.fakeId}/reactivate`,
    }),
    expect: hrSuperOnly(404),
  },

  {
    key: 'GET /offices',
    send: () => ({ method: 'GET', path: `${P}/offices` }),
    expect: allAuthenticated(200),
  },
  {
    key: 'GET /offices/:id',
    send: (ctx) => ({ method: 'GET', path: `${P}/offices/${ctx.officeId}` }),
    expect: allAuthenticated(200),
  },
  {
    key: 'POST /offices',
    send: () => ({ method: 'POST', path: `${P}/offices`, body: {} }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /offices/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/offices/${ctx.fakeId}`,
      body: { name: 'Matrix Office' },
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'GET /departments',
    send: () => ({ method: 'GET', path: `${P}/departments` }),
    expect: allAuthenticated(200),
  },
  {
    key: 'GET /departments/:id',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/departments/${ctx.deptAId}`,
    }),
    expect: allAuthenticated(200),
  },
  {
    key: 'POST /departments',
    send: () => ({ method: 'POST', path: `${P}/departments`, body: {} }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /departments/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/departments/${ctx.fakeId}`,
      body: { name: 'Matrix Department' },
    }),
    expect: hrSuperOnly(404),
  },

  {
    key: 'GET /schedules/shift-templates',
    send: () => ({ method: 'GET', path: `${P}/schedules/shift-templates` }),
    expect: hrSuperOnly(200),
  },
  {
    key: 'GET /schedules/shift-templates/:id',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/schedules/shift-templates/${ctx.fakeId}`,
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /schedules/shift-templates',
    send: () => ({
      method: 'POST',
      path: `${P}/schedules/shift-templates`,
      body: {},
    }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /schedules/shift-templates/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/schedules/shift-templates/${ctx.fakeId}`,
      body: { name: 'Matrix Shift' },
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'GET /schedules/assignments',
    send: () => ({ method: 'GET', path: `${P}/schedules/assignments` }),
    expect: hrSuperOnly(200),
  },
  {
    key: 'GET /schedules/assignments/:id',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/schedules/assignments/${ctx.fakeId}`,
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /schedules/assignments',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/schedules/assignments`,
      body: {
        employeeId: ctx.fakeId,
        shiftTemplateId: ctx.fakeId,
        effectiveFrom: '2026-01-05',
      },
    }),
    expect: hrSuperOnly(422),
  },
  {
    key: 'PATCH /schedules/assignments/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/schedules/assignments/${ctx.fakeId}`,
      body: { effectiveFrom: '2026-02-01' },
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'GET /schedules/holidays',
    send: () => ({ method: 'GET', path: `${P}/schedules/holidays` }),
    expect: hrSuperOnly(200),
  },
  {
    key: 'POST /schedules/holidays',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/schedules/holidays`,
      body: { officeId: ctx.fakeId, date: '2026-03-03', name: 'Matrix Day' },
    }),
    expect: hrSuperOnly(422),
  },
  {
    key: 'PATCH /schedules/holidays/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/schedules/holidays/${ctx.fakeId}`,
      body: { name: 'Matrix Day' },
    }),
    expect: hrSuperOnly(404),
  },

  {
    key: 'POST /attendance/clock-in',
    send: () => ({
      method: 'POST',
      path: `${P}/attendance/clock-in`,
      body: {},
    }),
    expect: staffOnly(400),
  },
  {
    key: 'POST /attendance/clock-out',
    send: () => ({
      method: 'POST',
      path: `${P}/attendance/clock-out`,
      body: {},
    }),
    expect: staffOnly(400),
  },
  {
    key: 'POST /attendance/adjustments',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/attendance/adjustments`,
      body: {
        employeeId: ctx.fakeId,
        type: 'in',
        occurredAt: '2026-01-05T01:00:00.000Z',
        workDate: '2026-01-05',
        reason: 'Matrix probe',
        idempotencyKey: 'matrix-adjust-1',
      },
    }),
    expect: hrSuperOnly(422),
  },
  {
    key: 'GET /attendance/current',
    send: () => ({ method: 'GET', path: `${P}/attendance/current` }),
    expect: allAuthenticated(200),
  },
  {
    key: 'GET /attendance/days',
    send: (_ctx, persona) => ({
      method: 'GET',
      path: `${P}/attendance/days?employeeId=${persona.targetId}`,
    }),
    expect: allAuthenticated(200),
  },
  {
    key: 'GET /attendance/days/:employeeId/:workDate',
    send: (_ctx, persona) => ({
      method: 'GET',
      path: `${P}/attendance/days/${persona.targetId}/2026-01-05`,
    }),
    expect: scopedRead(200, 404),
  },
  {
    key: 'GET /attendance/punches',
    send: (_ctx, persona) => ({
      method: 'GET',
      path: `${P}/attendance/punches?employeeId=${persona.targetId}`,
    }),
    expect: allAuthenticated(200),
  },

  {
    key: 'GET /leave/types',
    send: () => ({ method: 'GET', path: `${P}/leave/types` }),
    expect: staffOnly(200),
  },
  {
    key: 'GET /leave/types/:id',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/leave/types/${ctx.leaveTypeId}`,
    }),
    expect: staffOnly(200),
  },
  {
    key: 'POST /leave/types',
    send: () => ({ method: 'POST', path: `${P}/leave/types`, body: {} }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /leave/types/:id',
    send: (ctx) => ({
      method: 'PATCH',
      path: `${P}/leave/types/${ctx.fakeId}`,
      body: { name: 'Matrix Leave' },
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /leave/requests',
    send: () => ({ method: 'POST', path: `${P}/leave/requests`, body: {} }),
    expect: staffOnly(400),
  },
  {
    key: 'GET /leave/requests',
    send: () => ({ method: 'GET', path: `${P}/leave/requests` }),
    expect: staffOnly(200),
  },
  {
    key: 'GET /leave/requests/:id',
    send: (ctx, persona) => ({
      method: 'GET',
      path: `${P}/leave/requests/${persona.targetId === ctx.selfId ? ctx.reqReadSelf : ctx.reqReadStranger}`,
    }),
    expect: { ...scopedRead(200, 404), payrollView: DENIED },
  },
  {
    key: 'GET /leave/balances/:employeeId',
    send: (_ctx, persona) => ({
      method: 'GET',
      path: `${P}/leave/balances/${persona.targetId}`,
    }),
    expect: {
      employeeSelf: 200,
      employeeStranger: 404,
      managerReport: 200,
      managerStranger: 404,
      hrAll: 200,
      payrollView: DENIED,
      superAll: 200,
    },
  },
  {
    key: 'POST /leave/grants/yearly',
    send: () => ({
      method: 'POST',
      path: `${P}/leave/grants/yearly`,
      body: { year: 'not-a-year' },
    }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'PATCH /leave/requests/:id/decide',
    send: (ctx, persona) => ({
      method: 'PATCH',
      path: `${P}/leave/requests/${ctx.reqDecide[persona.name] ?? ctx.reqReadSelf}/decide`,
      body: { decision: 'reject' },
    }),
    expect: {
      employeeSelf: DENIED, // no leave:approve (guard)
      employeeStranger: DENIED,
      managerReport: 200, // current manager of the requester
      managerStranger: DENIED, // FORBIDDEN_LEAVE_DECISION
      hrAll: 200,
      payrollView: DENIED,
      superAll: 200,
    },
  },
  {
    key: 'POST /leave/requests/:id/cancel',
    send: (ctx, persona) => ({
      method: 'POST',
      path: `${P}/leave/requests/${ctx.reqCancel[persona.name] ?? ctx.reqReadSelf}/cancel`,
    }),
    expect: {
      employeeSelf: 200, // owner cancels own pending request
      employeeStranger: 404, // hidden out of scope
      managerReport: DENIED, // visible, but only owner/HR may cancel
      managerStranger: 404, // hidden out of scope
      hrAll: 200,
      payrollView: DENIED, // no leave:cancel (guard)
      superAll: 200,
    },
  },
  {
    key: 'POST /corrections/requests',
    send: () => ({
      method: 'POST',
      path: `${P}/corrections/requests`,
      body: {},
    }),
    expect: staffOnly(400),
  },
  {
    key: 'GET /corrections/requests',
    send: () => ({ method: 'GET', path: `${P}/corrections/requests` }),
    expect: staffOnly(200),
  },
  {
    key: 'GET /corrections/requests/:id',
    send: (ctx, persona) => ({
      method: 'GET',
      path: `${P}/corrections/requests/${persona.targetId === ctx.selfId ? ctx.corrReadSelf : ctx.corrReadStranger}`,
    }),
    expect: { ...scopedRead(200, 404), payrollView: DENIED },
  },
  {
    key: 'PATCH /corrections/requests/:id/decide',
    send: (ctx, persona) => ({
      method: 'PATCH',
      path: `${P}/corrections/requests/${ctx.corrDecide[persona.name] ?? ctx.corrReadSelf}/decide`,
      body: { decision: 'reject' },
    }),
    expect: {
      employeeSelf: DENIED, // no correction:approve (guard)
      employeeStranger: DENIED,
      managerReport: 200, // current manager of the requester
      managerStranger: DENIED, // FORBIDDEN_CORRECTION_DECISION
      hrAll: 200,
      payrollView: DENIED,
      superAll: 200,
    },
  },
  {
    key: 'POST /corrections/requests/:id/cancel',
    send: (ctx, persona) => ({
      method: 'POST',
      path: `${P}/corrections/requests/${ctx.corrCancel[persona.name] ?? ctx.corrReadSelf}/cancel`,
    }),
    expect: {
      employeeSelf: 200, // owner cancels own pending request
      employeeStranger: 404, // hidden out of scope
      managerReport: DENIED, // visible, but only owner/HR may cancel
      managerStranger: 404, // hidden out of scope
      hrAll: 200,
      payrollView: DENIED, // no correction:cancel (guard)
      superAll: 200,
    },
  },
  {
    key: 'GET /notifications',
    send: () => ({ method: 'GET', path: `${P}/notifications` }),
    expect: { ...allAuthenticated(200), anonymous: 401 },
  },
  {
    key: 'GET /notifications/unread-count',
    send: () => ({ method: 'GET', path: `${P}/notifications/unread-count` }),
    expect: { ...allAuthenticated(200), anonymous: 401 },
  },
  {
    key: 'PATCH /notifications/:id/read',
    send: () => ({
      method: 'PATCH',
      path: `${P}/notifications/11111111-1111-4111-8111-111111111111/read`,
    }),
    expect: { ...allAuthenticated(404), anonymous: 401 },
  },
  {
    key: 'POST /notifications/read-all',
    send: () => ({ method: 'POST', path: `${P}/notifications/read-all` }),
    expect: { ...allAuthenticated(200), anonymous: 401 },
  },

  {
    key: 'POST /periods',
    send: () => ({ method: 'POST', path: `${P}/periods`, body: {} }),
    expect: hrSuperOnly(400),
  },
  {
    key: 'GET /periods',
    send: () => ({ method: 'GET', path: `${P}/periods` }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 200,
      payrollView: 200, // locked/exported only, still a 200 list
      superAll: 200,
    },
  },
  {
    key: 'GET /periods/:id',
    variant: 'open period',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/periods/${ctx.openPeriodId}`,
    }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 200,
      payrollView: 404, // OPEN periods are hidden from payroll
      superAll: 200,
    },
  },
  {
    key: 'GET /periods/:id',
    variant: 'locked period',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/periods/${ctx.lockedPeriodId}`,
    }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 200,
      payrollView: 200,
      superAll: 200,
    },
  },
  {
    key: 'POST /periods/:id/lock',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/periods/${ctx.fakeId}/lock`,
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /periods/:id/unlock',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/periods/${ctx.fakeId}/unlock`,
    }),
    expect: hrSuperOnly(404),
  },
  {
    key: 'POST /periods/:id/export',
    send: (ctx) => ({
      method: 'POST',
      path: `${P}/periods/${ctx.fakeId}/export`,
    }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 404,
      payrollView: 404,
      superAll: 404,
    },
  },
  {
    key: 'GET /periods/:id/summary',
    variant: 'open period',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/periods/${ctx.openPeriodId}/summary`,
    }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 200,
      payrollView: 404,
      superAll: 200,
    },
  },
  {
    key: 'GET /periods/:id/summary',
    variant: 'locked period',
    send: (ctx) => ({
      method: 'GET',
      path: `${P}/periods/${ctx.lockedPeriodId}/summary`,
    }),
    expect: {
      employeeSelf: DENIED,
      employeeStranger: DENIED,
      managerReport: DENIED,
      managerStranger: DENIED,
      hrAll: 200,
      payrollView: 200,
      superAll: 200,
    },
  },

  // --- audit -----------------------------------------------------------------------
  {
    key: 'GET /audit/logs',
    send: () => ({ method: 'GET', path: `${P}/audit/logs` }),
    expect: hrSuperOnly(200),
  },

  // --- health ----------------------------------------------------------------------
  {
    key: 'GET /health/live',
    send: () => ({ method: 'GET', path: '/health/live' }),
    expect: { anonymous: 200 },
  },
  {
    key: 'GET /health/ready',
    send: () => ({ method: 'GET', path: '/health/ready' }),
    expect: { anonymous: 200 },
  },
];

describe('Authorization matrix (e2e, M6)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let ctx: MatrixCtx;
  let personas: Record<PersonaName, Persona>;

  beforeAll(async () => {
    const clock = createFakeClock('2026-01-05T00:30:00Z');
    app = await createTestApp(clock);
    people = await seedPeople(app);
    const u = people.users;
    const db = await getDb(app);

    const leaveType = await db.orm.public.LeaveType.create({
      name: 'Vacation',
      annualAllowance: 15,
      isPaid: true,
      active: true,
    });
    for (const employeeId of [u.empA1.id, u.empB1.id, u.hr.id]) {
      await db.orm.public.LeaveLedger.create({
        employeeId,
        leaveTypeId: leaveType.id,
        deltaDays: 15,
        reason: 'accrual',
        grantYear: 2026,
        requestId: null,
        note: 'Matrix grant',
      });
    }

    await seedAttendanceDay(app, u.empA1.id, '2026-01-05', 'present', 480);
    await seedAttendanceDay(app, u.empB1.id, '2026-01-05', 'present', 480);

    const pending = (
      employeeId: string,
      startDate: string,
      endDate: string,
      days: number,
    ) =>
      seedPendingLeave(app, employeeId, leaveType.id, startDate, endDate, days);

    const reqReadSelf = await pending(
      u.empA1.id,
      '2026-03-02',
      '2026-03-03',
      2,
    );
    const reqReadStranger = await pending(
      u.empB1.id,
      '2026-03-02',
      '2026-03-03',
      2,
    );
    const reqDecideManagerReport = await pending(
      u.empA1.id,
      '2026-03-09',
      '2026-03-10',
      2,
    );
    const reqDecideManagerStranger = await pending(
      u.empB1.id,
      '2026-03-09',
      '2026-03-10',
      2,
    );
    const reqDecideHr = await pending(
      u.empA1.id,
      '2026-03-16',
      '2026-03-16',
      1,
    );
    const reqDecideSuper = await pending(
      u.empB1.id,
      '2026-03-16',
      '2026-03-16',
      1,
    );
    const reqCancelEmployee = await pending(
      u.empA1.id,
      '2026-03-23',
      '2026-03-23',
      1,
    );
    const reqCancelStranger = await pending(
      u.empB1.id,
      '2026-03-23',
      '2026-03-23',
      1,
    );
    const reqCancelManagerReport = await pending(
      u.empA1.id,
      '2026-03-24',
      '2026-03-24',
      1,
    );
    const reqCancelHr = await pending(
      u.empB1.id,
      '2026-03-24',
      '2026-03-24',
      1,
    );
    const reqCancelSuper = await pending(
      u.empA1.id,
      '2026-03-25',
      '2026-03-25',
      1,
    );

    // Corrections fixtures (P2.1): schedule assignments covering the seeded
    // December workDates so decide() eligibility re-derivation passes
    // (proposed times are before the fixed matrix clock, 2026-01-05).
    const corrTemplate = await db.orm.public.ShiftTemplate.create({
      name: 'Matrix Regular',
      startTime: '09:00',
      endTime: '18:00',
      crossesMidnight: false,
      graceMinutes: 10,
      breakMinutes: 60,
      workingDays: [1, 2, 3, 4, 5],
    });
    for (const employeeId of [u.empA1.id, u.empB1.id]) {
      await db.orm.public.ScheduleAssignment.create({
        employeeId,
        shiftTemplateId: corrTemplate.id,
        effectiveFrom: '2025-12-01',
      });
    }
    const corrPending = (employeeId: string, workDate: string) =>
      db.orm.public.CorrectionRequest.create({
        employeeId,
        workDate,
        proposedIn: new Date(`${workDate}T01:00:00.000Z`),
        proposedOut: new Date(`${workDate}T10:00:00.000Z`),
        reason: 'Matrix correction',
        status: 'pending',
      });
    const corrReadSelf = await corrPending(u.empA1.id, '2025-12-29');
    const corrReadStranger = await corrPending(u.empB1.id, '2025-12-29');
    const corrDecideManagerReport = await corrPending(u.empA1.id, '2025-12-30');
    const corrDecideManagerStranger = await corrPending(
      u.empB1.id,
      '2025-12-30',
    );
    const corrDecideHr = await corrPending(u.empA1.id, '2026-01-02');
    const corrDecideSuper = await corrPending(u.empB1.id, '2026-01-02');
    const corrCancelEmployee = await corrPending(u.empA1.id, '2025-12-23');
    const corrCancelStranger = await corrPending(u.empB1.id, '2025-12-23');
    const corrCancelManagerReport = await corrPending(u.empA1.id, '2025-12-24');
    const corrCancelHr = await corrPending(u.empB1.id, '2025-12-24');
    const corrCancelSuper = await corrPending(u.empA1.id, '2025-12-25');

    const hrToken = mintAccessToken(u.hr.id, 'hr');
    const openPeriod = await createPeriod(
      app,
      hrToken,
      '2026-01-01',
      '2026-01-31',
    );
    const lockedPeriod = await createPeriod(
      app,
      hrToken,
      '2026-02-01',
      '2026-02-28',
    );
    await lockPeriod(app, hrToken, lockedPeriod.id);

    ctx = {
      fakeId: '11111111-1111-4111-8111-111111111111',
      officeId: people.officeId,
      deptAId: people.deptAId,
      leaveTypeId: leaveType.id,
      selfId: u.empA1.id,
      strangerId: u.empB1.id,
      reqReadSelf: reqReadSelf.id,
      reqReadStranger: reqReadStranger.id,
      reqDecide: {
        managerReport: reqDecideManagerReport.id,
        managerStranger: reqDecideManagerStranger.id,
        hrAll: reqDecideHr.id,
        superAll: reqDecideSuper.id,
      },
      reqCancel: {
        employeeSelf: reqCancelEmployee.id,
        employeeStranger: reqCancelStranger.id,
        managerReport: reqCancelManagerReport.id,
        managerStranger: reqCancelStranger.id,
        hrAll: reqCancelHr.id,
        superAll: reqCancelSuper.id,
      },
      corrReadSelf: corrReadSelf.id,
      corrReadStranger: corrReadStranger.id,
      corrDecide: {
        managerReport: corrDecideManagerReport.id,
        managerStranger: corrDecideManagerStranger.id,
        hrAll: corrDecideHr.id,
        superAll: corrDecideSuper.id,
      },
      corrCancel: {
        employeeSelf: corrCancelEmployee.id,
        employeeStranger: corrCancelStranger.id,
        managerReport: corrCancelManagerReport.id,
        managerStranger: corrCancelStranger.id,
        hrAll: corrCancelHr.id,
        superAll: corrCancelSuper.id,
      },
      openPeriodId: openPeriod.id,
      lockedPeriodId: lockedPeriod.id,
    };

    const empToken = mintAccessToken(u.empA1.id, 'employee');
    const mgrToken = mintAccessToken(u.mgrA.id, 'manager');
    const payrollToken = mintAccessToken(u.payroll.id, 'payroll');
    const superToken = mintAccessToken(u.super.id, 'super_admin');
    personas = {
      employeeSelf: {
        name: 'employeeSelf',
        token: empToken,
        targetId: u.empA1.id,
      },
      employeeStranger: {
        name: 'employeeStranger',
        token: empToken,
        targetId: u.empB1.id,
      },
      managerReport: {
        name: 'managerReport',
        token: mgrToken,
        targetId: u.empA1.id,
      },
      managerStranger: {
        name: 'managerStranger',
        token: mgrToken,
        targetId: u.empB1.id,
      },
      hrAll: { name: 'hrAll', token: hrToken, targetId: u.empA1.id },
      payrollView: {
        name: 'payrollView',
        token: payrollToken,
        targetId: u.empA1.id,
      },
      superAll: { name: 'superAll', token: superToken, targetId: u.empA1.id },
      anonymous: { name: 'anonymous', targetId: u.empA1.id },
    };
  }, 120_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('matrix covers every registered route (swagger completeness)', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('matrix probe').setVersion('0').build(),
    ) as { paths: Record<string, Record<string, unknown>> };

    const registered = new Set<string>();
    for (const [rawPath, operations] of Object.entries(document.paths)) {
      const path = rawPath
        .replace(/^\//, '')
        .replace(/^api\/v1\//, '')
        .replace(/\{([^}]+)\}/g, ':$1');
      for (const method of Object.keys(operations)) {
        registered.add(`${method.toUpperCase()} /${path}`);
      }
    }
    const covered = new Set(MATRIX.map((row) => row.key));
    const missing = [...registered].filter((route) => !covered.has(route));
    const phantom = [...covered].filter((route) => !registered.has(route));
    expect(missing, 'routes without a matrix row').toEqual([]);
    expect(phantom, 'matrix rows without a route').toEqual([]);
  });

  for (const row of MATRIX) {
    for (const [personaName, expected] of Object.entries(row.expect)) {
      const label = `${row.key}${row.variant ? ` (${row.variant})` : ''} as ${personaName}`;
      it(label, async () => {
        const persona = personas[personaName as PersonaName];
        const spec = row.send(ctx, persona);
        const client = http(app);
        let req =
          spec.method === 'GET'
            ? client.get(spec.path)
            : spec.method === 'POST'
              ? client.post(spec.path)
              : client.patch(spec.path);
        if (persona.token) req = req.set(bearer(persona.token));
        if (spec.body !== undefined) req = req.send(spec.body);
        const res = await req;
        const wanted = Array.isArray(expected) ? expected : [expected];
        expect(
          wanted,
          `${label} -> ${res.status} ${JSON.stringify(res.body)}`,
        ).toContain(res.status);
      });
    }
  }
});
