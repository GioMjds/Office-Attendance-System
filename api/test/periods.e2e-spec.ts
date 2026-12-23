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
  let mgrA: TokenPairBody;

  beforeAll(async () => {
    clock = createFakeClock('2026-06-01T00:00:00Z');
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    emp = await loginAs(app, people.users.empA2.email);
    payroll = await loginAs(app, people.users.payroll.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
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

  it('unlocks a locked period and clears day.locked flags', async () => {
    const period = await createPeriod(app, hr, '2026-10-01', '2026-10-31');
    const db = await getDb(app);
    const day = await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2026-10-15',
      'present',
    );
    await lockPeriod(app, hr, period.id);

    const lockedDay = await db.orm.public.AttendanceDay.where({
      id: day.id,
    }).first();
    expect(lockedDay?.locked).toBe(true);

    const res = await http(app)
      .post(`/api/v1/periods/${period.id}/unlock`)
      .set(bearer(hr))
      .expect(200);
    expect(res.body.status).toBe('open');
    expect(res.body.lockedAt).toBeNull();
    expect(res.body.lockedById).toBeNull();

    const cleared = await db.orm.public.AttendanceDay.where({
      id: day.id,
    }).first();
    expect(cleared?.locked).toBe(false);

    // Re-lock works after unlock.
    await lockPeriod(app, hr, period.id);
  });

  it('rejects unlock from OPEN', async () => {
    const period = await createPeriod(app, hr, '2026-11-01', '2026-11-30');

    const res = await http(app)
      .post(`/api/v1/periods/${period.id}/unlock`)
      .set(bearer(hr))
      .expect(409);
    expect(res.body.code).toBe('PERIOD_NOT_LOCKED');
  });

  it('rejects unlock from EXPORTED', async () => {
    // Seed the terminal state directly until S3 export exists (same pattern
    // as attendance.e2e-spec.ts "locked-period seam").
    const db = await getDb(app);
    const period = await db.orm.public.PayPeriod.create({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'exported',
      lockedAt: new Date('2026-12-31T00:00:00Z'),
      lockedById: people.users.hr.id,
      exportedAt: new Date('2027-01-01T00:00:00Z'),
    });

    const res = await http(app)
      .post(`/api/v1/periods/${period.id}/unlock`)
      .set(bearer(hr))
      .expect(409);
    expect(res.body.code).toBe('PERIOD_NOT_LOCKED');
  });

  it('blocks leave decide and cancel inside a locked period', async () => {
    const period = await createPeriod(app, hr, '2026-04-01', '2026-04-30');
    await lockPeriod(app, hr, period.id);

    const db = await getDb(app);
    // Reuse the Vacation type the blocker scenario created (name is unique).
    let leaveType = await db.orm.public.LeaveType.where({
      name: 'Vacation',
    }).first();
    if (!leaveType) {
      leaveType = await db.orm.public.LeaveType.create({
        name: 'Vacation',
        annualAllowance: 10,
      });
    }
    // Seed AFTER locking: a pending request would have blocked the lock itself.
    const pending = await seedPendingLeave(
      app,
      people.users.empA1.id,
      leaveType.id,
      '2026-04-10',
      '2026-04-11',
      2,
    );

    const decideRes = await http(app)
      .patch(`/api/v1/leave/requests/${pending.id}/decide`)
      .set(bearer(hr))
      .send({ decision: 'approve' })
      .expect(409);
    expect(decideRes.body.code).toBe('PERIOD_LOCKED');

    const approved = await db.orm.public.LeaveRequest.create({
      employeeId: people.users.empA1.id,
      leaveTypeId: leaveType.id,
      startDate: '2026-04-20',
      endDate: '2026-04-21',
      days: 2,
      status: 'approved',
      approverId: people.users.hr.id,
      decidedAt: new Date('2026-04-01T00:00:00Z'),
    });

    const cancelRes = await http(app)
      .post(`/api/v1/leave/requests/${approved.id}/cancel`)
      .set(bearer(hr))
      .expect(409);
    expect(cancelRes.body.code).toBe('PERIOD_LOCKED');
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
    // A past month: the §4.1 guard rejects future-dated adjustments before
    // the lock check, so the fixture must be in the past for DAY_LOCKED.
    const period = await createPeriod(app, hr, '2025-12-01', '2025-12-31');
    await seedAttendanceDay(
      app,
      people.users.empA1.id,
      '2025-12-10',
      'present',
    );
    await lockPeriod(app, hr, period.id);

    const res = await http(app)
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2025-12-10T09:00:00.000Z',
        workDate: '2025-12-10',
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

    // Keep the seeded open session (May 31 01:00Z) inside the §4.1 16h guard
    // so the race tests lock-vs-clock-out, not the session-length rule.
    clock.set('2026-05-31T10:00:00Z');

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
    clock.set('2026-06-01T00:00:00Z');
  });

  it('exports a locked period matching the fixture byte for byte', async () => {
    const period = await createPeriod(app, hr, '2026-06-01', '2026-06-30');
    const db = await getDb(app);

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

  it('lists audit logs for HR with the pagination envelope', async () => {
    const res = await http(app)
      .get('/api/v1/audit/logs')
      .set(bearer(hr))
      .expect(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(typeof res.body.items[0].at).toBe('string');
  });

  it('filters by entity, action and actorId', async () => {
    const byEntity = await http(app)
      .get('/api/v1/audit/logs?entity=pay_period&action=period.locked')
      .set(bearer(hr))
      .expect(200);
    expect(byEntity.body.total).toBeGreaterThan(0);
    for (const row of byEntity.body.items) {
      expect(row.entity).toBe('pay_period');
      expect(row.action).toBe('period.locked');
    }

    const byActor = await http(app)
      .get(`/api/v1/audit/logs?actorId=${people.users.hr.id}`)
      .set(bearer(hr))
      .expect(200);
    for (const row of byActor.body.items) {
      expect(row.actorId).toBe(people.users.hr.id);
    }
  });

  it('filters by inclusive date range', async () => {
    const wide = await http(app)
      .get('/api/v1/audit/logs?from=2020-01-01&to=2100-01-01')
      .set(bearer(hr))
      .expect(200);
    expect(wide.body.total).toBeGreaterThan(0);

    const future = await http(app)
      .get('/api/v1/audit/logs?from=2999-01-01&to=2999-01-31')
      .set(bearer(hr))
      .expect(200);
    expect(future.body.total).toBe(0);
    expect(future.body.items).toEqual([]);

    await http(app)
      .get('/api/v1/audit/logs?from=2026-02-01&to=2026-01-01')
      .set(bearer(hr))
      .expect(400);
  });

  it('denies audit read to employee, manager and payroll', async () => {
    for (const actor of [emp, mgrA, payroll]) {
      await http(app).get('/api/v1/audit/logs').set(bearer(actor)).expect(403);
    }
  });
});
