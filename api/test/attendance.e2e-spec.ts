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
 * Attendance e2e (M3): spec scenarios 1–4 + 7, adjustments/audit,
 * concurrency, nightly reconciliation, locked-period seam.
 * Time is controlled by overriding ClockService with a FakeClock.
 *
 * Order-dependent by design (shared seeded state). Login budget: 4
 * (hr, mgrA, empA1, empA2) - reuse the tokens.
 */
describe('Attendance (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let empA1: TokenPairBody;
  let empA2: TokenPairBody;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  async function auditRowsFor(entityId: string) {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    return app
      .get(PrismaService)
      .db.orm.public.AuditLog.where({
        entityId,
      })
      .all();
  }

  async function getAttendanceService() {
    const { AttendanceService } =
      await import('../src/modules/attendance/attendance.service.js');
    return app.get(AttendanceService);
  }

  const punch = (
    t: TokenPairBody,
    kind: 'clock-in' | 'clock-out',
    key: string,
  ) =>
    http()
      .post(`/api/v1/attendance/${kind}`)
      .set(bearer(t))
      .send({ idempotencyKey: key });

  beforeAll(async () => {
    clock = createFakeClock('2026-01-05T00:30:00Z'); // Mon 08:30 Manila
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    empA1 = await loginAs(app, people.users.empA1.email);
    empA2 = await loginAs(app, people.users.empA2.email);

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
        workingDays: [1],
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
    await assign(people.users.empA2.id, night.body.id as string);
    // empB1 reports to mgrB - used below as the out-of-team "stranger".
    await assign(people.users.empB1.id, regular.body.id as string);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('scenario 1: overnight shift lands on one Monday present day', async () => {
    clock.set('2026-01-05T13:58:00Z'); // Mon 21:58 Manila
    const inRes = await punch(empA2, 'clock-in', 'night-in-1').expect(200);
    expect(inRes.body.day.workDate).toBe('2026-01-05');
    clock.set('2026-01-05T22:03:00Z'); // Tue 06:03 Manila
    const outRes = await punch(empA2, 'clock-out', 'night-out-1').expect(200);
    expect(outRes.body.day.workDate).toBe('2026-01-05');
    expect(outRes.body.day.status).toBe('present');
    expect(outRes.body.day.workedMinutes).toBe(485);
  });

  it('scenario 2: late by one minute past grace', async () => {
    clock.set('2026-01-05T01:11:00Z'); // 09:11 Manila, grace 10
    const inRes = await punch(empA1, 'clock-in', 'late-in-1').expect(200);
    expect(inRes.body.day.status).toBe('late');
    expect(inRes.body.day.lateMinutes).toBe(11);
    clock.set('2026-01-05T10:00:00Z'); // 18:00 Manila
    await punch(empA1, 'clock-out', 'late-out-1').expect(200);
  });

  it('scenario 3: double-tap with same key replays identically, one punch', async () => {
    clock.set('2026-01-06T01:00:00Z'); // Tue 09:00 Manila
    const first = await punch(empA1, 'clock-in', 'dup-1').expect(200);
    // /current reports the open session and its day.
    const current = await http()
      .get('/api/v1/attendance/current')
      .set(bearer(empA1))
      .expect(200);
    expect(current.body.openPunch.id).toBe(first.body.punch.id);
    expect(current.body.day.workDate).toBe('2026-01-06');
    const second = await punch(empA1, 'clock-in', 'dup-1').expect(200);
    expect(second.body.punch.id).toBe(first.body.punch.id);
    const list = await http()
      .get(
        `/api/v1/attendance/punches?employeeId=${people.users.empA1.id}&workDate=2026-01-06`,
      )
      .set(bearer(empA1))
      .expect(200);
    expect(list.body.items).toHaveLength(1);
  });

  it('scenario 4: open session rules reject second in and stray out', async () => {
    clock.set('2026-01-06T01:05:00Z');
    const secondIn = await punch(empA1, 'clock-in', 'dup-2');
    expect(secondIn.status).toBe(409);
    expect(secondIn.body.code).toBe('OPEN_SESSION_EXISTS');
    clock.set('2026-01-06T10:00:00Z');
    await punch(empA1, 'clock-out', 'dup-out-1').expect(200);
    const strayOut = await punch(empA1, 'clock-out', 'dup-out-2');
    expect(strayOut.status).toBe(409);
    expect(strayOut.body.code).toBe('NO_OPEN_SESSION');
    // After clock-out /current has no open session but keeps the day.
    const closed = await http()
      .get('/api/v1/attendance/current')
      .set(bearer(empA1))
      .expect(200);
    expect(closed.body.openPunch).toBeNull();
    expect(closed.body.day.workDate).toBe('2026-01-06');
  });

  it('scenario 7: scope — manager sees reports, strangers get 404', async () => {
    // empA1 and empA2 both report to mgrA.
    const reportDay = await http()
      .get(`/api/v1/attendance/days/${people.users.empA1.id}/2026-01-05`)
      .set(bearer(mgrA))
      .expect(200);
    expect(reportDay.body.status).toBe('late');
    await http()
      .get(`/api/v1/attendance/days/${people.users.empA2.id}/2026-01-05`)
      .set(bearer(mgrA))
      .expect(200);
    // Cross-employee read (self scope) is denied.
    const crossEmployee = await http()
      .get(`/api/v1/attendance/days/${people.users.empA2.id}/2026-01-05`)
      .set(bearer(empA1))
      .expect(404);
    expect(crossEmployee.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
    // empB1 reports to mgrB: give them a day, then mgrA must not see it.
    await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empB1.id,
        type: 'in',
        occurredAt: '2026-01-05T01:00:00Z',
        workDate: '2026-01-05',
        reason: 'Stranger-day fixture',
        idempotencyKey: 'stranger-day-1',
      })
      .expect(201);
    const stranger = await http()
      .get(`/api/v1/attendance/days/${people.users.empB1.id}/2026-01-05`)
      .set(bearer(mgrA))
      .expect(404);
    expect(stranger.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
  });

  it('unscheduled day (Saturday) clock-in → 422 NO_SCHEDULE_FOR_DATE', async () => {
    clock.set('2026-01-10T01:00:00Z'); // Sat 09:00 Manila
    const res = await punch(empA1, 'clock-in', 'sat-1');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('NO_SCHEDULE_FOR_DATE');
  });

  it('HR adjustment recomputes the day and writes an audit row', async () => {
    // Back inside Wednesday's shift window: an open session past the cutoff
    // would be `incomplete`, not `present`.
    clock.set('2026-01-07T01:00:00Z'); // Wed 09:00 Manila
    const adjIn = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2026-01-07T01:00:00Z',
        workDate: '2026-01-07',
        reason: 'Forgot to clock in',
        idempotencyKey: 'adj-in-1',
      })
      .expect(201);
    expect(adjIn.body.day.status).toBe('present');
    expect(adjIn.body.day.workedMinutes).toBe(0);

    // §4.1: HR adjustments may not be future-dated — move the clock to the
    // clock-out time before posting it.
    clock.set('2026-01-07T10:00:00Z');
    const adjOut = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'out',
        occurredAt: '2026-01-07T10:00:00Z',
        workDate: '2026-01-07',
        reason: 'Forgot to clock out',
        idempotencyKey: 'adj-out-1',
      })
      .expect(201);
    expect(adjOut.body.day.workedMinutes).toBe(540);

    const future = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2026-01-07T11:00:00Z',
        workDate: '2026-01-07',
        reason: 'Future-dated adjustment',
        idempotencyKey: 'adj-future-1',
      });
    expect(future.status).toBe(422);
    expect(future.body.code).toBe('PUNCH_TIME_IN_FUTURE');

    // §4.1: an adjustment completing a >16h session is rejected.
    clock.set('2026-01-07T18:00:00Z'); // 17h after the 01:00Z in-punch
    const tooLong = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'out',
        occurredAt: '2026-01-07T18:00:00Z',
        workDate: '2026-01-07',
        reason: 'Too long',
        idempotencyKey: 'adj-too-long-1',
      });
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.code).toBe('SESSION_TOO_LONG');

    const rows = await auditRowsFor(adjOut.body.punch.id as string);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe('punch.adjusted');

    // Missing reason is a validation error; non-HR cannot adjust at all.
    const noReason = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2026-01-07T02:00:00Z',
        workDate: '2026-01-07',
        reason: '   ',
        idempotencyKey: 'adj-bad-1',
      });
    expect(noReason.status).toBe(400);
    const asEmployee = await http()
      .post('/api/v1/attendance/adjustments')
      .set(bearer(empA1))
      .send({
        employeeId: people.users.empA1.id,
        type: 'in',
        occurredAt: '2026-01-07T02:00:00Z',
        workDate: '2026-01-07',
        reason: 'self serve',
        idempotencyKey: 'adj-bad-2',
      })
      .expect(403);
    expect(asEmployee.body.code).toBe('PERMISSION_DENIED');
  });

  it('concurrency: parallel clock-ins yield exactly one session', async () => {
    clock.set('2026-01-08T01:00:00Z'); // Thu 09:00 Manila
    const [a, b] = await Promise.all([
      punch(empA1, 'clock-in', 'par-1'),
      punch(empA1, 'clock-in', 'par-2'),
    ]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const list = await http()
      .get(
        `/api/v1/attendance/punches?employeeId=${people.users.empA1.id}&workDate=2026-01-08`,
      )
      .set(bearer(empA1))
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    await punch(empA1, 'clock-out', 'par-out').expect(200);
  });

  it('nightly reconciliation marks a missed day absent, idempotently', async () => {
    clock.set('2026-01-09T04:00:00Z'); // Fri 12:00 Manila; Thu cutoff long past
    const att = await getAttendanceService();
    await att.reconcileDueDays(clock.now());
    const day = await http()
      .get(`/api/v1/attendance/days/${people.users.mgrA.id}/2026-01-08`)
      .set(bearer(hr))
      .expect(200);
    expect(day.body.status).toBe('absent');
    // Re-running changes nothing: still absent, still one row.
    await att.reconcileDueDays(clock.now());
    const list = await http()
      .get(
        `/api/v1/attendance/days?employeeId=${people.users.mgrA.id}&from=2026-01-08&to=2026-01-08`,
      )
      .set(bearer(hr))
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].status).toBe('absent');
  });

  it('locked-period seam: writes into a locked period are rejected', async () => {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    await app.get(PrismaService).db.orm.public.PayPeriod.create({
      startDate: '2026-02-02',
      endDate: '2026-02-27',
      status: 'locked',
      lockedAt: new Date('2026-02-01T00:00:00Z'),
      lockedById: people.users.hr.id,
    });
    clock.set('2026-02-02T01:00:00Z'); // Mon 09:00 Manila
    const res = await punch(empA1, 'clock-in', 'locked-1');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DAY_LOCKED');
  });

  it('clock-out after more than 16h open session → 422 SESSION_TOO_LONG', async () => {
    clock.set('2026-01-09T01:00:00Z'); // Fri 09:00 Manila
    await punch(empA1, 'clock-in', 'max-in-1').expect(200);
    clock.set('2026-01-09T18:00:01Z'); // 17h later
    const res = await punch(empA1, 'clock-out', 'max-out-1');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('SESSION_TOO_LONG');
  });
});
