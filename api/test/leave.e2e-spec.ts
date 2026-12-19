import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createFakeClock,
  createTestApp,
  loginAs,
  seedPeople,
  type FakeClock,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Leave e2e (M4): spec scenarios 5, 6, 8, 9, approve-time balance recheck,
 * cancel reversals, attendance on_leave seam, concurrent approve-vs-cancel,
 * yearly-grant idempotency. Order-dependent by design (shared state).
 * Login budget: 4 (hr, mgrA, mgrB, empA1) — reuse the tokens.
 *
 * Vacation balance for empA1 across the suite:
 *   accrual 15 → S5 approved −4 ⇒ 11 → Jan19/20 approved −2 ⇒ 9, cancelled +2 ⇒ 11
 *   → Jan28/29 approved (scenario 9) −2 ⇒ 9 → concurrent test ±2 ⇒ 7 or 9.
 */
describe('Leave (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let mgrB: TokenPairBody;
  let empA1: TokenPairBody;
  let vacationTypeId: string;
  let s5RequestId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  async function db() {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    return app.get(PrismaService).db;
  }

  async function insertAccrual(
    employeeId: string,
    leaveTypeId: string,
    days: number,
  ) {
    return (await db()).orm.public.LeaveLedger.create({
      employeeId,
      leaveTypeId,
      deltaDays: days,
      reason: 'accrual',
      grantYear: 2026,
      requestId: null,
      note: 'test accrual',
    });
  }

  async function auditRowsFor(entityId: string) {
    return (await db()).orm.public.AuditLog.where({ entityId }).all();
  }

  async function balanceOf(
    token: TokenPairBody,
    employeeId: string,
    leaveTypeId: string,
  ) {
    const res = await http()
      .get(`/api/v1/leave/balances/${employeeId}`)
      .set(bearer(token))
      .expect(200);
    const found = (
      res.body.balances as Array<{ leaveTypeId: string; balance: number }>
    ).find((b) => b.leaveTypeId === leaveTypeId);
    return found?.balance;
  }

  const createRequest = (
    t: TokenPairBody,
    leaveTypeId: string,
    startDate: string,
    endDate: string,
    reason?: string,
  ) =>
    http()
      .post('/api/v1/leave/requests')
      .set(bearer(t))
      .send({ leaveTypeId, startDate, endDate, ...(reason ? { reason } : {}) });

  const decide = (
    t: TokenPairBody,
    id: string,
    decision: 'approve' | 'reject',
  ) =>
    http()
      .patch(`/api/v1/leave/requests/${id}/decide`)
      .set(bearer(t))
      .send({ decision });

  beforeAll(async () => {
    clock = createFakeClock('2026-01-02T01:00:00Z'); // Fri 09:00 Manila
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    mgrB = await loginAs(app, people.users.mgrB.email);
    empA1 = await loginAs(app, people.users.empA1.email);

    const template = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Regular',
        startTime: '09:00',
        endTime: '18:00',
        crossesMidnight: false,
        graceMinutes: 10,
        breakMinutes: 60,
        workingDays: [1, 2, 3, 4, 5],
      })
      .expect(201);
    for (const emp of [people.users.empA1, people.users.mgrA]) {
      await http()
        .post('/api/v1/schedules/assignments')
        .set(bearer(hr))
        .send({
          employeeId: emp.id,
          shiftTemplateId: template.body.id as string,
          effectiveFrom: '2026-01-05',
        })
        .expect(201);
    }

    const vacation = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hr))
      .send({ name: 'Vacation', annualAllowance: 15, isPaid: true })
      .expect(201);
    vacationTypeId = vacation.body.id as string;
    await insertAccrual(people.users.empA1.id, vacationTypeId, 15);
    await insertAccrual(people.users.mgrA.id, vacationTypeId, 15);

    // Wednesday holiday inside the scenario-5 range.
    await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({
        officeId: people.officeId,
        date: '2026-01-07',
        name: 'Midweek holiday',
      })
      .expect(201);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('leave types: HR creates, duplicate name 409, employee manage → 403', async () => {
    const dup = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hr))
      .send({ name: 'Vacation', annualAllowance: 5 })
      .expect(409);
    expect(dup.body.code).toBe('LEAVE_TYPE_NAME_TAKEN');

    const forbidden = await http()
      .post('/api/v1/leave/types')
      .set(bearer(empA1))
      .send({ name: 'Sneaky', annualAllowance: 99 })
      .expect(403);
    expect(forbidden.body.code).toBe('PERMISSION_DENIED');

    const list = await http()
      .get('/api/v1/leave/types')
      .set(bearer(empA1))
      .expect(200);
    expect(
      (list.body.items as Array<{ name: string }>).some(
        (t) => t.name === 'Vacation',
      ),
    ).toBe(true);
  });

  it('employee request without reason → 422 LEAVE_REASON_REQUIRED', async () => {
    const res = await createRequest(
      empA1,
      vacationTypeId,
      '2026-02-16',
      '2026-02-16',
    );
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('LEAVE_REASON_REQUIRED');
  });

  it('scenario 5: Mon–Fri across a Wednesday holiday counts 4 days', async () => {
    const res = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-05',
      '2026-01-09',
      'Family trip',
    ).expect(201);
    expect(res.body.days).toBe(4);
    expect(res.body.status).toBe('pending');
    s5RequestId = res.body.id as string;
  });

  it('scenario 6: overlapping request rejected; adjacent range OK, pending-cancel writes no ledger', async () => {
    const overlap = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-07',
      '2026-01-13',
      'Overlap',
    );
    expect(overlap.status).toBe(422);
    expect(overlap.body.code).toBe('OVERLAP_DETECTED');

    const adjacent = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-12',
      '2026-01-13',
      'Adjacent',
    ).expect(201);
    expect(adjacent.body.days).toBe(2);
    const cancelled = await http()
      .post(`/api/v1/leave/requests/${adjacent.body.id as string}/cancel`)
      .set(bearer(empA1))
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    // Pending never deducted: balance is still the untouched accrual.
    expect(await balanceOf(empA1, people.users.empA1.id, vacationTypeId)).toBe(
      15,
    );
  });

  it('decide: employee → 403 guard, wrong manager → 403, right manager approves atomically', async () => {
    const byEmployee = await decide(empA1, s5RequestId, 'approve');
    expect(byEmployee.status).toBe(403);
    expect(byEmployee.body.code).toBe('PERMISSION_DENIED');

    const byWrongManager = await decide(mgrB, s5RequestId, 'approve');
    expect(byWrongManager.status).toBe(403);
    expect(byWrongManager.body.code).toBe('FORBIDDEN_LEAVE_DECISION');

    // Move "today" inside the leave range so the attendance listener materializes due days.
    clock.set('2026-01-08T02:00:00Z'); // Thu 10:00 Manila
    const approved = await decide(mgrA, s5RequestId, 'approve').expect(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.approverId).toBe(people.users.mgrA.id);

    const again = await decide(mgrA, s5RequestId, 'reject');
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('LEAVE_REQUEST_NOT_PENDING');

    const audits = await auditRowsFor(s5RequestId);
    expect(audits.some((a) => a.action === 'leave.approved')).toBe(true);
  });

  it('attendance seam: covered working day is on_leave, the holiday stays holiday', async () => {
    const thu = await http()
      .get(`/api/v1/attendance/days/${people.users.empA1.id}/2026-01-08`)
      .set(bearer(empA1))
      .expect(200);
    expect(thu.body.status).toBe('on_leave');
    const wed = await http()
      .get(`/api/v1/attendance/days/${people.users.empA1.id}/2026-01-07`)
      .set(bearer(empA1))
      .expect(200);
    expect(wed.body.status).toBe('holiday'); // BR-5 precedence: holiday > on_leave
  });

  it('cancelling approved leave that already started → 422 CANCELLATION_OUT_OF_SCOPE', async () => {
    const res = await http()
      .post(`/api/v1/leave/requests/${s5RequestId}/cancel`)
      .set(bearer(empA1));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CANCELLATION_OUT_OF_SCOPE');
  });

  it('balance: summary + breakdown; stranger manager gets 404', async () => {
    expect(await balanceOf(empA1, people.users.empA1.id, vacationTypeId)).toBe(
      11,
    );
    const stranger = await http()
      .get(`/api/v1/leave/balances/${people.users.empA1.id}`)
      .set(bearer(mgrB));
    expect(stranger.status).toBe(404);
    expect(stranger.body.code).toBe('EMPLOYEE_NOT_FOUND');
  });

  it('cancel approved-before-start: reversal restores balance, future day never materializes', async () => {
    const req = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-19',
      '2026-01-20',
      'Short break',
    ).expect(201);
    await decide(mgrA, req.body.id as string, 'approve').expect(200);
    expect(await balanceOf(empA1, people.users.empA1.id, vacationTypeId)).toBe(
      9,
    );

    const cancelled = await http()
      .post(`/api/v1/leave/requests/${req.body.id as string}/cancel`)
      .set(bearer(empA1))
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    expect(await balanceOf(empA1, people.users.empA1.id, vacationTypeId)).toBe(
      11,
    );

    const day = await http()
      .get(`/api/v1/attendance/days/${people.users.empA1.id}/2026-01-19`)
      .set(bearer(empA1));
    expect(day.status).toBe(404);
    expect(day.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
  });

  it('scenario 8: self-approval impossible (even for a manager); HR approves; manager reason optional', async () => {
    const own = await createRequest(
      mgrA,
      vacationTypeId,
      '2026-01-26',
      '2026-01-27',
    ).expect(201);
    expect(own.body.days).toBe(2);
    const selfApprove = await decide(mgrA, own.body.id as string, 'approve');
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.code).toBe('FORBIDDEN_LEAVE_DECISION');
    const byHr = await decide(hr, own.body.id as string, 'approve').expect(200);
    expect(byHr.body.status).toBe('approved');
  });

  it('insufficient balance at request time → 422 INSUFFICIENT_BALANCE', async () => {
    const short = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hr))
      .send({ name: 'Short', annualAllowance: 0, isPaid: true })
      .expect(201);
    const res = await createRequest(
      empA1,
      short.body.id as string,
      '2026-02-16',
      '2026-02-16',
      'One day',
    );
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INSUFFICIENT_BALANCE');
  });

  it('approve-time recheck: second pending cannot overdraw the last days', async () => {
    const pair = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hr))
      .send({ name: 'Pair Leave', annualAllowance: 3, isPaid: true })
      .expect(201);
    const pairId = pair.body.id as string;
    await insertAccrual(people.users.empA1.id, pairId, 3);

    const a = await createRequest(
      empA1,
      pairId,
      '2026-02-02',
      '2026-02-04',
      'A',
    ).expect(201);
    const b = await createRequest(
      empA1,
      pairId,
      '2026-02-09',
      '2026-02-11',
      'B',
    ).expect(201);
    await decide(mgrA, a.body.id as string, 'approve').expect(200);

    const second = await decide(mgrA, b.body.id as string, 'approve');
    expect(second.status).toBe(422);
    expect(second.body.code).toBe('INSUFFICIENT_BALANCE');
    const stillPending = await http()
      .get(`/api/v1/leave/requests/${b.body.id as string}`)
      .set(bearer(empA1))
      .expect(200);
    expect(stillPending.body.status).toBe('pending');
    await http()
      .post(`/api/v1/leave/requests/${b.body.id as string}/cancel`)
      .set(bearer(empA1))
      .expect(200);
  });

  it('weekend-only range → 422 LEAVE_NO_WORKING_DAYS', async () => {
    const res = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-10',
      '2026-01-11',
      'Weekend',
    );
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('LEAVE_NO_WORKING_DAYS');
  });

  it('list/get scope: stranger manager sees nothing (404 / empty list)', async () => {
    const list = await http()
      .get(`/api/v1/leave/requests?employeeId=${people.users.empB1.id}`)
      .set(bearer(mgrA))
      .expect(200);
    expect(list.body.items).toHaveLength(0);

    const single = await http()
      .get(`/api/v1/leave/requests/${s5RequestId}`)
      .set(bearer(mgrB));
    expect(single.status).toBe(404);
    expect(single.body.code).toBe('LEAVE_REQUEST_NOT_FOUND');

    const own = await http()
      .get(`/api/v1/leave/requests/${s5RequestId}`)
      .set(bearer(empA1))
      .expect(200);
    expect(own.body.id).toBe(s5RequestId);
  });

  it('scenario 9: transfer moves decision rights to the new manager', async () => {
    const req = await createRequest(
      empA1,
      vacationTypeId,
      '2026-01-28',
      '2026-01-29',
      'Transfer test',
    ).expect(201);

    await http()
      .patch(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(hr))
      .send({ managerId: people.users.mgrB.id })
      .expect(200);

    const oldManager = await decide(mgrA, req.body.id as string, 'approve');
    expect(oldManager.status).toBe(403);
    expect(oldManager.body.code).toBe('FORBIDDEN_LEAVE_DECISION');

    const newManager = await decide(
      mgrB,
      req.body.id as string,
      'approve',
    ).expect(200);
    expect(newManager.body.status).toBe('approved');

    // Restore the org chart for the tests below.
    await http()
      .patch(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(hr))
      .send({ managerId: people.users.mgrA.id })
      .expect(200);
  });

  it('concurrent approve vs cancel ends in one consistent state', async () => {
    const req = await createRequest(
      empA1,
      vacationTypeId,
      '2026-03-02',
      '2026-03-03',
      'Race',
    ).expect(201);
    const before = await balanceOf(
      empA1,
      people.users.empA1.id,
      vacationTypeId,
    );

    const settled = await Promise.allSettled([
      decide(mgrA, req.body.id as string, 'approve'),
      http()
        .post(`/api/v1/leave/requests/${req.body.id as string}/cancel`)
        .set(bearer(empA1)),
    ]);
    const statuses = settled.map((s) =>
      s.status === 'fulfilled' ? s.value.status : 0,
    );
    // Legal interleavings: cancel wins ([409,200] -> cancelled, no ledger),
    // approve wins then cancel rejects is impossible here (cancel-before-start
    // of an approved request succeeds+reverses), so [200,200] -> cancelled
    // with reversal is also consistent. What must NEVER happen: 5xx, a
    // double deduction, or status/balance disagreement.
    expect(statuses.every((s) => s === 200 || s === 409)).toBe(true);
    expect(statuses).toContain(200);

    const final = await http()
      .get(`/api/v1/leave/requests/${req.body.id as string}`)
      .set(bearer(empA1))
      .expect(200);
    const after = await balanceOf(empA1, people.users.empA1.id, vacationTypeId);
    if (final.body.status === 'approved') {
      expect(after).toBe((before ?? 0) - 2);
    } else {
      expect(final.body.status).toBe('cancelled');
      expect(after).toBe(before);
    }
  });

  it('yearly grant is idempotent per employee/type/year', async () => {
    const first = await http()
      .post('/api/v1/leave/grants/yearly')
      .set(bearer(hr))
      .send({ year: 2026 })
      .expect(200);
    expect(first.body.granted).toBeGreaterThan(0);

    const second = await http()
      .post('/api/v1/leave/grants/yearly')
      .set(bearer(hr))
      .send({ year: 2026 })
      .expect(200);
    expect(second.body.granted).toBe(0);

    const rows = await (
      await db()
    ).orm.public.LeaveLedger.where({
      employeeId: people.users.empA2.id,
      leaveTypeId: vacationTypeId,
      reason: 'accrual',
      grantYear: 2026,
    }).all();
    expect(rows).toHaveLength(1);
  });
});
