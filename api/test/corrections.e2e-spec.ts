import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createFakeClock,
  createTestApp,
  loginAs,
  mintAccessToken,
  seedPeople,
  type FakeClock,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';
import { getDb, seedAttendanceDay } from './helpers/m5-e2e.js';

/**
 * P2.1 corrections e2e: filing-window/eligibility/parity/span checks,
 * duplicate-pending (sequential + concurrent), locked periods (at filing
 * and between filing and approval), decision-time re-derivation,
 * authorization (guard vs service 403s), HR fallback, cancel rules,
 * approve-vs-cancel race, read scoping, audit rows.
 *
 * Order-dependent by design (shared seeded state; ids stored across its):
 *   incompleteApprovedId (out-only approve) → audit test
 *   approvedPairId       (absent pair approve) → cancel-approved, read 404
 *   rejectedReqId        (decide-auth request, then rejected by mgrA)
 * Login budget: 4 (hr, mgrA, mgrB, empA1); empA2/empB1/payroll are minted.
 * Clock anchor JAN21 = Wed 2026-01-21 12:00 Manila (window Jan 7–21).
 * Times in comments are Manila local; literals are UTC (`01:00Z` = 09:00).
 */
describe('Corrections P2.1 (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let mgrB: TokenPairBody;
  let empA1: TokenPairBody;
  let empA2: TokenPairBody;
  let empB1: TokenPairBody;
  let payroll: TokenPairBody;
  let incompleteApprovedId: string;
  let approvedPairId: string;
  let rejectedReqId: string;

  const JAN21 = '2026-01-21T04:00:00Z'; // Wed 12:00 Manila
  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  async function auditRowsFor(entityId: string) {
    return (await getDb(app)).orm.public.AuditLog.where({ entityId }).all();
  }

  async function punchesFor(employeeId: string, workDate: string) {
    return (await getDb(app)).orm.public.Punch.where({
      employeeId,
      workDate,
    }).all();
  }

  async function seedPunch(input: {
    employeeId: string;
    type: 'in' | 'out';
    occurredAt: string;
    workDate: string;
    idempotencyKey: string;
    source?: 'web' | 'adjustment' | 'correction';
    reason?: string;
    adjustedById?: string | null;
  }) {
    return (await getDb(app)).orm.public.Punch.create({
      employeeId: input.employeeId,
      type: input.type,
      occurredAt: new Date(input.occurredAt),
      workDate: input.workDate,
      source: input.source ?? 'web',
      idempotencyKey: input.idempotencyKey,
      reason: input.reason ?? null,
      adjustedById: input.adjustedById ?? null,
    });
  }

  const fileCorrection = (
    t: TokenPairBody,
    body: {
      workDate: string;
      proposedIn?: string;
      proposedOut?: string;
      reason?: string;
    },
  ) => http().post('/api/v1/corrections/requests').set(bearer(t)).send(body);

  const decide = (
    t: TokenPairBody,
    id: string,
    decision: 'approve' | 'reject',
    decisionNote?: string,
  ) =>
    http()
      .patch(`/api/v1/corrections/requests/${id}/decide`)
      .set(bearer(t))
      .send({ decision, ...(decisionNote ? { decisionNote } : {}) });

  const cancel = (t: TokenPairBody, id: string) =>
    http().post(`/api/v1/corrections/requests/${id}/cancel`).set(bearer(t));

  // The T6 listener recomputes asynchronously from the decide tx's
  // perspective — poll the day until it reaches the expected status.
  async function pollDayStatus(
    employeeId: string,
    workDate: string,
    want: string,
  ): Promise<{ status: string; workedMinutes: number }> {
    for (let attempt = 0; attempt < 50; attempt++) {
      const res = await http()
        .get(`/api/v1/attendance/days/${employeeId}/${workDate}`)
        .set(bearer(hr));
      if (res.status === 200 && res.body.status === want) {
        return res.body as { status: string; workedMinutes: number };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`day ${workDate} never reached status ${want}`);
  }

  beforeAll(async () => {
    clock = createFakeClock('2026-01-05T00:30:00Z'); // Mon 08:30 Manila
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    mgrB = await loginAs(app, people.users.mgrB.email);
    empA1 = await loginAs(app, people.users.empA1.email);
    empA2 = mintAccessToken(people.users.empA2.id, 'employee');
    empB1 = mintAccessToken(people.users.empB1.id, 'employee');
    payroll = mintAccessToken(people.users.payroll.id, 'payroll');

    const regular = await http()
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
    const night = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Night',
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
        graceMinutes: 0,
        breakMinutes: 0,
        workingDays: [1, 2, 3, 4, 5],
      })
      .expect(201);
    const assign = (employeeId: string, shiftTemplateId: string) =>
      http()
        .post('/api/v1/schedules/assignments')
        .set(bearer(hr))
        .send({ employeeId, shiftTemplateId, effectiveFrom: '2026-01-05' })
        .expect(201);
    await assign(people.users.empA1.id, regular.body.id as string);
    await assign(people.users.mgrA.id, regular.body.id as string);
    await assign(people.users.empA2.id, regular.body.id as string);
    await assign(people.users.empB1.id, night.body.id as string);

    // Approved leave covering Thu 2026-01-15 (ineligibility fixture) and a
    // Wed 2026-01-14 office holiday — both seeded directly.
    const db = await getDb(app);
    const leaveType = await db.orm.public.LeaveType.create({
      name: 'Vacation',
      annualAllowance: 15,
      isPaid: true,
      active: true,
    });
    await db.orm.public.LeaveRequest.create({
      employeeId: people.users.empA1.id,
      leaveTypeId: leaveType.id,
      startDate: '2026-01-15',
      endDate: '2026-01-15',
      days: 1,
      reason: 'Seeded approved leave',
      status: 'approved',
      approverId: people.users.hr.id,
      decidedAt: new Date('2026-01-02T01:00:00Z'),
    });
    await db.orm.public.Holiday.create({
      officeId: people.officeId,
      date: '2026-01-14',
      name: 'Correction test holiday',
    });
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('schema: missing reason / no proposed side / unknown field / bad workDate → 400', async () => {
    clock.set(JAN21);
    const both = {
      workDate: '2026-01-19',
      proposedOut: '2026-01-19T10:00:00Z',
    };
    expect((await fileCorrection(empA1, both)).status).toBe(400);
    expect(
      (
        await fileCorrection(empA1, {
          workDate: '2026-01-19',
          reason: 'Forgot both',
        })
      ).status,
    ).toBe(400);
    const unknown = await http()
      .post('/api/v1/corrections/requests')
      .set(bearer(empA1))
      .send({ ...both, reason: 'x', extraField: 1 });
    expect(unknown.status).toBe(400); // strictObject
    expect(
      (
        await fileCorrection(empA1, {
          workDate: '19-01-2026',
          proposedOut: '2026-01-19T10:00:00Z',
          reason: 'bad date',
        })
      ).status,
    ).toBe(400);
  });

  it('happy path: out-only on an incomplete day → approve recomputes to present, originals untouched', async () => {
    clock.set(JAN21);
    const emp = people.users.empA1.id;
    await seedAttendanceDay(app, emp, '2026-01-19', 'incomplete');
    const original = await seedPunch({
      employeeId: emp,
      type: 'in',
      occurredAt: '2026-01-19T01:00:00Z', // Mon 09:00 Manila
      workDate: '2026-01-19',
      idempotencyKey: 'corr-in-0119',
    });

    const filed = await fileCorrection(empA1, {
      workDate: '2026-01-19',
      proposedOut: '2026-01-19T10:00:00Z', // Mon 18:00 Manila
      reason: 'Forgot to clock out',
    }).expect(201);
    expect(filed.body.status).toBe('pending');
    incompleteApprovedId = filed.body.id as string;
    // Filing writes no audit row (decisions/cancels only).
    expect(await auditRowsFor(incompleteApprovedId)).toHaveLength(0);

    const approved = await decide(mgrA, incompleteApprovedId, 'approve').expect(
      200,
    );
    expect(approved.body.status).toBe('approved');
    expect(approved.body.approverId).toBe(people.users.mgrA.id);

    const day = await pollDayStatus(emp, '2026-01-19', 'present');
    expect(day.workedMinutes).toBe(540); // 09:00–18:00

    const punches = await punchesFor(emp, '2026-01-19');
    expect(punches).toHaveLength(2);
    const kept = punches.find((p) => p.id === original.id);
    expect(kept?.type).toBe('in');
    expect(kept?.source).toBe('web');
    expect(kept?.occurredAt?.toISOString()).toBe('2026-01-19T01:00:00.000Z');
    const added = punches.find((p) => p.source === 'correction');
    expect(added?.type).toBe('out');
    expect(added?.idempotencyKey).toBe(
      `correction:${incompleteApprovedId}:out`,
    );
    expect(added?.reason).toBe('Forgot to clock out');

    const audits = await auditRowsFor(incompleteApprovedId);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('correction.approved');
    expect(audits[0]?.actorId).toBe(people.users.mgrA.id);
  });

  it('happy path: pair on an absent day (no day row) → approve creates a present day', async () => {
    clock.set(JAN21);
    const filed = await fileCorrection(empA1, {
      workDate: '2026-01-20',
      proposedIn: '2026-01-20T01:00:00Z',
      proposedOut: '2026-01-20T10:00:00Z',
      reason: 'Forgot both punches',
    }).expect(201);
    approvedPairId = filed.body.id as string;

    await decide(mgrA, approvedPairId, 'approve').expect(200);
    const day = await pollDayStatus(
      people.users.empA1.id,
      '2026-01-20',
      'present',
    );
    expect(day.workedMinutes).toBe(540);

    const added = (
      await punchesFor(people.users.empA1.id, '2026-01-20')
    ).filter((p) => p.source === 'correction');
    expect(added.map((p) => p.idempotencyKey).sort()).toEqual([
      `correction:${approvedPairId}:in`,
      `correction:${approvedPairId}:out`,
    ]);
  });

  it('happy path: overnight pair on a night shift spans midnight', async () => {
    clock.set(JAN21);
    const emp = people.users.empB1.id; // reports to mgrB, Night template
    const filed = await fileCorrection(empB1, {
      workDate: '2026-01-19',
      proposedIn: '2026-01-19T14:00:00Z', // Mon 22:00 Manila
      proposedOut: '2026-01-19T22:00:00Z', // Tue 06:00 Manila (next local day)
      reason: 'Night shift correction',
    }).expect(201);

    await decide(mgrB, filed.body.id as string, 'approve').expect(200);
    const day = await pollDayStatus(emp, '2026-01-19', 'present');
    expect(day.workedMinutes).toBe(480); // 22:00–06:00
  });

  it('ineligible days: complete day / holiday / approved-leave day → 422 CORRECTION_DAY_INELIGIBLE', async () => {
    clock.set(JAN21);
    const emp = people.users.empA1.id;
    await seedAttendanceDay(app, emp, '2026-01-08', 'present', 540);
    await seedPunch({
      employeeId: emp,
      type: 'in',
      occurredAt: '2026-01-08T01:00:00Z',
      workDate: '2026-01-08',
      idempotencyKey: 'corr-comp-in',
    });
    await seedPunch({
      employeeId: emp,
      type: 'out',
      occurredAt: '2026-01-08T10:00:00Z',
      workDate: '2026-01-08',
      idempotencyKey: 'corr-comp-out',
    });

    const complete = await fileCorrection(empA1, {
      workDate: '2026-01-08',
      proposedOut: '2026-01-08T11:00:00Z',
      reason: 'Extra out',
    });
    expect(complete.status).toBe(422);
    expect(complete.body.code).toBe('CORRECTION_DAY_INELIGIBLE');

    const holiday = await fileCorrection(empA1, {
      workDate: '2026-01-14',
      proposedIn: '2026-01-14T01:00:00Z',
      proposedOut: '2026-01-14T10:00:00Z',
      reason: 'Holiday correction',
    });
    expect(holiday.status).toBe(422);
    expect(holiday.body.code).toBe('CORRECTION_DAY_INELIGIBLE');

    const onLeave = await fileCorrection(empA1, {
      workDate: '2026-01-15',
      proposedIn: '2026-01-15T01:00:00Z',
      proposedOut: '2026-01-15T10:00:00Z',
      reason: 'Leave-day correction',
    });
    expect(onLeave.status).toBe(422);
    expect(onLeave.body.code).toBe('CORRECTION_DAY_INELIGIBLE');

    const created = (
      await (
        await getDb(app)
      ).orm.public.CorrectionRequest.where({
        employeeId: emp,
      }).all()
    ).filter((r) =>
      ['2026-01-08', '2026-01-14', '2026-01-15'].includes(r.workDate),
    );
    expect(created).toHaveLength(0); // no partial writes
  });

  it('parity: proposing an existing side → CORRECTION_SIDE_NOT_MISSING; omitting a missing side → CORRECTION_SIDE_REQUIRED', async () => {
    clock.set(JAN21);
    const emp = people.users.empA1.id;
    await seedAttendanceDay(app, emp, '2026-01-12', 'incomplete');
    await seedPunch({
      employeeId: emp,
      type: 'in',
      occurredAt: '2026-01-12T01:00:00Z',
      workDate: '2026-01-12',
      idempotencyKey: 'corr-in-0112',
    });

    const present = await fileCorrection(empA1, {
      workDate: '2026-01-12',
      proposedIn: '2026-01-12T02:00:00Z', // in already exists
      reason: 'Duplicate in',
    });
    expect(present.status).toBe(422);
    expect(present.body.code).toBe('CORRECTION_SIDE_NOT_MISSING');

    const omitted = await fileCorrection(empA1, {
      workDate: '2026-01-16',
      proposedIn: '2026-01-16T01:00:00Z', // absent day: out also missing
      reason: 'In only',
    });
    expect(omitted.status).toBe(422);
    expect(omitted.body.code).toBe('CORRECTION_SIDE_REQUIRED');
  });

  it('window & time: today−15 and tomorrow → CORRECTION_WINDOW_EXPIRED; 16h+1m span and future times → CORRECTION_TIME_INVALID', async () => {
    clock.set(JAN21);
    const old = await fileCorrection(empA1, {
      workDate: '2026-01-06', // today − 15
      proposedIn: '2026-01-06T01:00:00Z',
      proposedOut: '2026-01-06T10:00:00Z',
      reason: 'Too old',
    });
    expect(old.status).toBe(422);
    expect(old.body.code).toBe('CORRECTION_WINDOW_EXPIRED');

    const tomorrow = await fileCorrection(empA1, {
      workDate: '2026-01-22',
      proposedIn: '2026-01-22T01:00:00Z',
      proposedOut: '2026-01-22T10:00:00Z',
      reason: 'Future date',
    });
    expect(tomorrow.status).toBe(422);
    expect(tomorrow.body.code).toBe('CORRECTION_WINDOW_EXPIRED');

    clock.set('2026-01-22T04:00:00Z'); // Thu 12:00 Manila — span pair is past
    const span = await fileCorrection(empA1, {
      workDate: '2026-01-21',
      proposedIn: '2026-01-21T00:00:00Z',
      proposedOut: '2026-01-21T16:01:00Z', // 16h + 1m
      reason: 'Too long',
    });
    expect(span.status).toBe(422);
    expect(span.body.code).toBe('CORRECTION_TIME_INVALID');

    clock.set(JAN21);
    const future = await fileCorrection(empA1, {
      workDate: '2026-01-21',
      proposedIn: '2026-01-21T05:00:00Z', // 13:00 Manila, after fake now (12:00)
      proposedOut: '2026-01-21T10:00:00Z',
      reason: 'Future in',
    });
    expect(future.status).toBe(422);
    expect(future.body.code).toBe('CORRECTION_TIME_INVALID');
  });

  it('duplicate pending: sequential second file → 409; concurrent double-file → exactly one 201', async () => {
    clock.set(JAN21);
    const body = {
      workDate: '2026-01-15',
      proposedIn: '2026-01-15T01:00:00Z',
      proposedOut: '2026-01-15T10:00:00Z',
      reason: 'Duplicate me',
    };
    await fileCorrection(empA2, body).expect(201);
    const second = await fileCorrection(empA2, body);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('CORRECTION_PENDING_EXISTS');

    const raced = {
      workDate: '2026-01-16',
      proposedIn: '2026-01-16T01:00:00Z',
      proposedOut: '2026-01-16T10:00:00Z',
      reason: 'Race me',
    };
    const results = await Promise.all([
      fileCorrection(empA2, raced),
      fileCorrection(empA2, raced),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe(
      'CORRECTION_PENDING_EXISTS',
    );
  });

  it('locked: filing inside a locked period → 409 DAY_LOCKED', async () => {
    const db = await getDb(app);
    await db.orm.public.PayPeriod.create({
      startDate: '2026-02-09',
      endDate: '2026-02-13',
      status: 'locked',
      lockedAt: new Date('2026-02-01T00:00:00Z'),
      lockedById: people.users.hr.id,
    });
    clock.set('2026-02-16T04:00:00Z'); // Mon 12:00 Manila; window Feb 2–16
    const res = await fileCorrection(empA1, {
      workDate: '2026-02-11',
      proposedIn: '2026-02-11T01:00:00Z',
      proposedOut: '2026-02-11T10:00:00Z',
      reason: 'Locked day',
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DAY_LOCKED');
  });

  it('locked between filing and approval: decide → 409, request stays pending, zero punches inserted', async () => {
    clock.set('2026-02-23T04:00:00Z'); // Mon 12:00 Manila; window Feb 9–23
    const filed = await fileCorrection(empA1, {
      workDate: '2026-02-20',
      proposedIn: '2026-02-20T01:00:00Z',
      proposedOut: '2026-02-20T10:00:00Z',
      reason: 'File before lock',
    }).expect(201);
    const id = filed.body.id as string;

    const db = await getDb(app);
    await db.orm.public.PayPeriod.create({
      startDate: '2026-02-20',
      endDate: '2026-02-20',
      status: 'locked',
      lockedAt: new Date('2026-02-21T00:00:00Z'),
      lockedById: people.users.hr.id,
    });

    const res = await decide(mgrA, id, 'approve');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DAY_LOCKED');

    const still = await http()
      .get(`/api/v1/corrections/requests/${id}`)
      .set(bearer(empA1))
      .expect(200);
    expect(still.body.status).toBe('pending');
    expect(await punchesFor(people.users.empA1.id, '2026-02-20')).toHaveLength(
      0,
    );
  });

  it('decision-time re-derivation: gap filled meanwhile → approve 422, no correction punches, still pending', async () => {
    clock.set(JAN21);
    const emp = people.users.empA1.id;
    await seedAttendanceDay(app, emp, '2026-01-13', 'incomplete');
    await seedPunch({
      employeeId: emp,
      type: 'in',
      occurredAt: '2026-01-13T01:00:00Z',
      workDate: '2026-01-13',
      idempotencyKey: 'corr-in-0113',
    });
    const filed = await fileCorrection(empA1, {
      workDate: '2026-01-13',
      proposedOut: '2026-01-13T10:00:00Z',
      reason: 'Forgot out',
    }).expect(201);
    const id = filed.body.id as string;

    // HR fills the gap directly (source=adjustment). Seeded via DB so the
    // day row stays 'incomplete' — the HTTP adjustment path would recompute
    // it to 'present' and trip the earlier day-status gate instead.
    await seedPunch({
      employeeId: emp,
      type: 'out',
      occurredAt: '2026-01-13T10:00:00Z',
      workDate: '2026-01-13',
      idempotencyKey: 'corr-gap-out',
      source: 'adjustment',
      reason: 'HR filled it meanwhile',
      adjustedById: people.users.hr.id,
    });

    const res = await decide(mgrA, id, 'approve');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CORRECTION_SIDE_NOT_MISSING');

    const punches = await punchesFor(emp, '2026-01-13');
    expect(punches).toHaveLength(2);
    expect(punches.filter((p) => p.source === 'correction')).toHaveLength(0);
    const still = await http()
      .get(`/api/v1/corrections/requests/${id}`)
      .set(bearer(empA1))
      .expect(200);
    expect(still.body.status).toBe('pending');
  });

  it('decide authorization: employee → guard 403 PERMISSION_DENIED; wrong manager → service 403 FORBIDDEN_CORRECTION_DECISION', async () => {
    clock.set(JAN21);
    const filed = await fileCorrection(empA1, {
      workDate: '2026-01-09',
      proposedIn: '2026-01-09T01:00:00Z',
      proposedOut: '2026-01-09T10:00:00Z',
      reason: 'Decide auth fixture',
    }).expect(201);
    rejectedReqId = filed.body.id as string;

    const byEmployee = await decide(empA1, rejectedReqId, 'approve');
    expect(byEmployee.status).toBe(403);
    expect(byEmployee.body.code).toBe('PERMISSION_DENIED'); // no correction:approve

    const byWrongManager = await decide(mgrB, rejectedReqId, 'approve');
    expect(byWrongManager.status).toBe(403);
    expect(byWrongManager.body.code).toBe('FORBIDDEN_CORRECTION_DECISION');

    const audits = await auditRowsFor(rejectedReqId);
    expect(audits).toHaveLength(0); // failed attempts write nothing
  });

  it('reject path: fields set, one correction.rejected audit row, zero punches; re-decide → 409', async () => {
    clock.set(JAN21);
    const res = await decide(
      mgrA,
      rejectedReqId,
      'reject',
      'Not supported by punch logs',
    ).expect(200);
    expect(res.body.status).toBe('rejected');
    expect(res.body.approverId).toBe(people.users.mgrA.id);
    expect(res.body.decisionNote).toBe('Not supported by punch logs');
    expect(res.body.decidedAt).not.toBeNull();

    expect(await punchesFor(people.users.empA1.id, '2026-01-09')).toHaveLength(
      0,
    );

    const audits = await auditRowsFor(rejectedReqId);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('correction.rejected');
    expect(audits[0]?.actorId).toBe(people.users.mgrA.id);

    const again = await decide(mgrA, rejectedReqId, 'approve');
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('CORRECTION_REQUEST_NOT_PENDING');
  });

  it('HR fallback: employee with no manager — manager cannot decide (403), HR can (200)', async () => {
    clock.set(JAN21);
    const emp = people.users.empA2.id;
    const filed = await fileCorrection(empA2, {
      workDate: '2026-01-19',
      proposedIn: '2026-01-19T01:00:00Z',
      proposedOut: '2026-01-19T10:00:00Z',
      reason: 'No-manager fixture',
    }).expect(201);
    const id = filed.body.id as string;

    const db = await getDb(app);
    await db.orm.public.Employee.where({ id: emp }).update({ managerId: null });

    const byManager = await decide(mgrA, id, 'approve');
    expect(byManager.status).toBe(403);
    expect(byManager.body.code).toBe('FORBIDDEN_CORRECTION_DECISION');

    const byHr = await decide(hr, id, 'approve').expect(200);
    expect(byHr.body.status).toBe('approved');

    await db.orm.public.Employee.where({ id: emp }).update({
      managerId: people.users.mgrA.id,
    });
    const day = await pollDayStatus(emp, '2026-01-19', 'present');
    expect(day.workedMinutes).toBe(540);
  });

  it('cancel rules: visible non-owner manager → 403; stranger manager → 404; owner → 200; HR → 200; non-pending → 409', async () => {
    clock.set(JAN21);
    const filed = await fileCorrection(empA1, {
      workDate: '2026-01-07', // today − 14: window boundary is inclusive
      proposedIn: '2026-01-07T01:00:00Z',
      proposedOut: '2026-01-07T10:00:00Z',
      reason: 'Cancel fixture',
    }).expect(201);
    const id = filed.body.id as string;

    const byManager = await cancel(mgrA, id);
    expect(byManager.status).toBe(403);
    expect(byManager.body.code).toBe('FORBIDDEN_CORRECTION_CANCELLATION');

    const byStranger = await cancel(mgrB, id);
    expect(byStranger.status).toBe(404); // peek visibility: existence never leaks
    expect(byStranger.body.code).toBe('CORRECTION_REQUEST_NOT_FOUND');

    const byOwner = await cancel(empA1, id).expect(200);
    expect(byOwner.body.status).toBe('cancelled');
    const audits = await auditRowsFor(id);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('correction.cancelled');
    expect(audits[0]?.actorId).toBe(people.users.empA1.id);

    const again = await cancel(empA1, id);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('CORRECTION_REQUEST_NOT_PENDING');

    // HR cancels somebody else's pending request (empA1's Jan 12 incomplete day).
    const hrFixture = await fileCorrection(empA1, {
      workDate: '2026-01-12',
      proposedOut: '2026-01-12T10:00:00Z',
      reason: 'HR cancel fixture',
    }).expect(201);
    const byHr = await cancel(hr, hrFixture.body.id as string).expect(200);
    expect(byHr.body.status).toBe('cancelled');

    // Approved / rejected requests are final.
    const cancelApproved = await cancel(empA1, approvedPairId);
    expect(cancelApproved.status).toBe(409);
    expect(cancelApproved.body.code).toBe('CORRECTION_REQUEST_NOT_PENDING');
    const cancelRejected = await cancel(empA1, rejectedReqId);
    expect(cancelRejected.status).toBe(409);
    expect(cancelRejected.body.code).toBe('CORRECTION_REQUEST_NOT_PENDING');
  });

  it('race: concurrent approve vs cancel → exactly one 200 and one 409, final state consistent', async () => {
    clock.set(JAN21);
    const emp = people.users.empA2.id;
    const filed = await fileCorrection(empA2, {
      workDate: '2026-01-20',
      proposedIn: '2026-01-20T01:00:00Z',
      proposedOut: '2026-01-20T10:00:00Z',
      reason: 'Race fixture',
    }).expect(201);
    const id = filed.body.id as string;

    const [decideRes, cancelRes] = await Promise.all([
      decide(mgrA, id, 'approve'),
      cancel(empA2, id),
    ]);
    expect([decideRes.status, cancelRes.status].sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);

    const final = await http()
      .get(`/api/v1/corrections/requests/${id}`)
      .set(bearer(hr))
      .expect(200);
    const correctionPunches = (await punchesFor(emp, '2026-01-20')).filter(
      (p) => p.source === 'correction',
    );
    if (final.body.status === 'approved') {
      expect(correctionPunches).toHaveLength(2);
    } else {
      expect(final.body.status).toBe('cancelled');
      expect(correctionPunches).toHaveLength(0);
    }
  });

  it('read scoping: own/team/all lists, payroll guard 403, invisible single → 404, unauthenticated → 401', async () => {
    const unauthenticated = await http().get('/api/v1/corrections/requests');
    expect(unauthenticated.status).toBe(401);

    const own = await http()
      .get('/api/v1/corrections/requests?limit=100')
      .set(bearer(empA1))
      .expect(200);
    expect(own.body.items.length).toBeGreaterThan(0);
    expect(
      (own.body.items as Array<{ employeeId: string }>).every(
        (r) => r.employeeId === people.users.empA1.id,
      ),
    ).toBe(true);

    const team = await http()
      .get('/api/v1/corrections/requests?limit=100')
      .set(bearer(mgrA))
      .expect(200);
    const teamEmployeeIds = (
      team.body.items as Array<{ employeeId: string }>
    ).map((r) => r.employeeId);
    expect(teamEmployeeIds).toContain(people.users.empA1.id);
    expect(teamEmployeeIds).toContain(people.users.empA2.id);
    expect(teamEmployeeIds).not.toContain(people.users.empB1.id);

    const payrollList = await http()
      .get('/api/v1/corrections/requests')
      .set(bearer(payroll));
    expect(payrollList.status).toBe(403);
    expect(payrollList.body.code).toBe('PERMISSION_DENIED');

    const invisible = await http()
      .get(`/api/v1/corrections/requests/${approvedPairId}`)
      .set(bearer(mgrB));
    expect(invisible.status).toBe(404);
    expect(invisible.body.code).toBe('CORRECTION_REQUEST_NOT_FOUND');

    const missing = await http()
      .get('/api/v1/corrections/requests/11111111-1111-4111-8111-111111111111')
      .set(bearer(empA1));
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('CORRECTION_REQUEST_NOT_FOUND');
  });

  it('audit summary: exactly one terminal audit row per decided/cancelled request', async () => {
    const approved = await auditRowsFor(incompleteApprovedId);
    expect(approved.map((a) => a.action)).toEqual(['correction.approved']);
    const rejected = await auditRowsFor(rejectedReqId);
    expect(rejected.map((a) => a.action)).toEqual(['correction.rejected']);
  });
});
