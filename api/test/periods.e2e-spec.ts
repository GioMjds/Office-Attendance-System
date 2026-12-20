import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestNodeApplication } from '@nestjs/platform-node';
import {
  createFakeClock,
  createTestApp,
  loginAs,
  seedPeople,
  type FakeClock,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';
import {
  bearer,
  createPeriod,
  expectCsvFixture,
  exportPeriod,
  getDb,
  getPeriod,
  http,
  lockPeriod,
  seedAttendanceDay,
  seedIncompleteDay,
  seedOpenSession,
  seedPendingLeave,
} from './helpers/m5-e2e.js';

describe('Periods lock (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let emp: TokenPairBody;
  let payroll: TokenPairBody;

  beforeAll(async () => {
    clock = createFakeClock('2026-06-01T00:00:00Z');
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    emp = await loginAs(app, people.users.empA2.email);
    payroll = await loginAs(app, people.users.payroll.email);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('rejects lock listing every blocker type', async () => {
    const period = await createPeriod(app, hr, '2026-01-01', '2026-01-31');
    const db = await getDb(app);
    const leaveType = await db.orm.public.LeaveType.create({
      name: 'Vacation',
      annualAllowance: 10,
    });
    await seedIncompleteDay(app, people.users.empA1.id, '2026-01-15');
    await seedPendingLeave(
      app,
      people.users.empA1.id,
      leaveType.id,
      '2026-01-20',
      '2026-01-21',
      2,
    );
    await seedOpenSession(app, people.users.empA2.id, '2026-01-31');

    const res = await http(app)
      .post(`/api/v1/periods/${period.id}/lock`)
      .set(bearer(hr))
      .expect(409);

    expect(res.body.code).toBe('PERIOD_HAS_BLOCKERS');
    const types = (res.body.details.blockers as { type: string }[]).map(
      (b) => b.type,
    );
    expect(types).toEqual(
      expect.arrayContaining([
        'incomplete_day',
        'pending_leave',
        'open_session',
      ]),
    );
  });

  it('locks a clean period, marks days locked and audits', async () => {
    const period = await createPeriod(app, hr, '2026-02-01', '2026-02-28');
    const db = await getDb(app);
    const day = await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-02-10',
      'present',
    );

    const locked = await lockPeriod(app, hr, period.id);
    expect(locked.status).toBe('locked');

    const after = await db.orm.public.AttendanceDay.where({
      id: day.id,
    }).first();
    expect(after?.locked).toBe(true);

    const audit = await db.orm.public.AuditLog.where({
      entity: 'pay_period',
      entityId: period.id,
      action: 'period.locked',
    }).first();
    expect(audit).toBeDefined();
  });

  it('rejects locking twice', async () => {
    const period = await createPeriod(app, hr, '2026-03-01', '2026-03-31');
    await lockPeriod(app, hr, period.id);

    const res = await http(app)
      .post(`/api/v1/periods/${period.id}/lock`)
      .set(bearer(hr))
      .expect(409);
    expect(res.body.code).toBe('PERIOD_NOT_OPEN');
  });

  it('rejects an adjustment inside a locked period', async () => {
    const period = await createPeriod(app, hr, '2026-04-01', '2026-04-30');
    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-04-10',
      'present',
    );
    await lockPeriod(app, hr, period.id);

    const res = await http(app)
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2026-04-10T09:00:00.000Z',
        workDate: '2026-04-10',
        reason: 'Post-lock check',
        idempotencyKey: 'post-lock-adjust-1',
      })
      .expect(409);
    expect(res.body.code).toBe('DAY_LOCKED');
  });

  it('lock vs clock-out race keeps invariants', async () => {
    const period = await createPeriod(app, hr, '2026-05-01', '2026-05-31');
    await seedAttendanceDay(
      app,
      people.users.empA2.id,
      '2026-05-31',
      'present',
    );
    await seedOpenSession(app, people.users.empA2.id, '2026-05-31');

    const [lockRes, outRes] = await Promise.all([
      http(app).post(`/api/v1/periods/${period.id}/lock`).set(bearer(hr)),
      http(app)
        .post('/api/v1/attendance/clock-out')
        .set(bearer(emp))
        .send({ idempotencyKey: 'race-out-1' }),
    ]);

    expect([200, 409]).toContain(lockRes.status);
    expect([200, 409]).toContain(outRes.status); // never 500
    // A successful lock means the open session was already closed.
    if (lockRes.status === 200) expect(outRes.status).toBe(200);
    // A rejected clock-out can only be the lock winning.
    if (outRes.status === 409) expect(lockRes.status).toBe(200);
    // If the punch won, the period is still open and a second lock succeeds.
    if (lockRes.status === 409) await lockPeriod(app, hr, period.id);
  });

  it('exports a locked period matching the fixture byte for byte', async () => {
    const period = await createPeriod(app, hr, '2026-06-01', '2026-06-30');
    const db = await getDb(app);

    // Reuse the Vacation type an earlier scenario may have created (name is unique).
    let vacation = await db.orm.public.LeaveType.where({
      name: 'Vacation',
    }).first();
    if (!vacation) {
      vacation = await db.orm.public.LeaveType.create({
        name: 'Vacation',
        annualAllowance: 10,
      });
    }
    const sick = await db.orm.public.LeaveType.create({
      name: 'Sick Leave',
      annualAllowance: 10,
    });

    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-06-01',
      'present',
      480,
    );
    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-06-02',
      'late',
      450,
    );
    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-06-03',
      'absent',
      0,
    );
    await seedAttendanceDay(
      app,
      people.users.empA2.id,
      '2026-06-01',
      'present',
      480,
    );

    const decidedAt = new Date('2026-06-01T00:00:00Z');
    await db.orm.public.LeaveRequest.create({
      employeeId: people.users.empA1.id,
      leaveTypeId: vacation.id,
      startDate: '2026-06-08',
      endDate: '2026-06-09',
      days: 2,
      status: 'approved',
      approverId: people.users.hr.id,
      decidedAt,
    });
    await db.orm.public.LeaveRequest.create({
      employeeId: people.users.empA2.id,
      leaveTypeId: sick.id,
      startDate: '2026-06-10',
      endDate: '2026-06-10',
      days: 1,
      status: 'approved',
      approverId: people.users.hr.id,
      decidedAt,
    });

    await lockPeriod(app, hr, period.id);

    const res = await exportPeriod(app, hr, period.id);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain(
      'oas-2026-06-01_2026-06-30.csv',
    );
    expectCsvFixture(res.text);

    const after = await getPeriod(app, hr, period.id);
    expect(after.status).toBe('exported');
    expect(after.exportedAt).not.toBeNull();

    // Re-export while EXPORTED: identical bytes, exportedAt unchanged.
    const again = await exportPeriod(app, hr, period.id);
    expect(again.text).toBe(res.text);
    expect((await getPeriod(app, hr, period.id)).exportedAt).toBe(
      after.exportedAt,
    );
  });

  it('rejects export of an OPEN period (409 HR, 404 payroll)', async () => {
    const period = await createPeriod(app, hr, '2026-07-01', '2026-07-31');

    const hrRes = await http(app)
      .post(`/api/v1/periods/${period.id}/export`)
      .set(bearer(hr))
      .expect(409);
    expect(hrRes.body.code).toBe('PERIOD_NOT_LOCKED');

    const payrollRes = await http(app)
      .post(`/api/v1/periods/${period.id}/export`)
      .set(bearer(payroll))
      .expect(404);
    expect(payrollRes.body.code).toBe('PERIOD_NOT_FOUND');
  });

  it('serves summary to payroll only for locked/exported periods', async () => {
    const period = await createPeriod(app, hr, '2026-08-01', '2026-08-31');
    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-08-03',
      'present',
      480,
    );
    await lockPeriod(app, hr, period.id);

    // Payroll (period:export, no OPEN visibility): OPEN summary is hidden.
    const open = await createPeriod(app, hr, '2026-09-01', '2026-09-30');
    await http(app)
      .get(`/api/v1/periods/${open.id}/summary`)
      .set(bearer(payroll))
      .expect(404);

    const res = await http(app)
      .get(`/api/v1/periods/${period.id}/summary`)
      .set(bearer(payroll))
      .expect(200);
    const row = res.body.rows.find(
      (r: { employeeNo: string }) => r.employeeNo === 'EMP-A1',
    );
    expect(row).toBeDefined();
    expect(row.present).toBe(1);
    expect(row.workedMinutes).toBe(480);

    // Employees hold no period:export at all -> guard answers 403.
    await http(app)
      .get(`/api/v1/periods/${period.id}/summary`)
      .set(bearer(emp))
      .expect(403);
  });
});
