import type { NestNodeApplication } from '@nestjs/platform-node';
import { EventEmitter2 } from '@nestjs/event-emitter';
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
import { getDb } from './helpers/m5-e2e.js';

/**
 * Notifications events (P2.5): emits from leave/corrections, the @OnEvent
 * listener, deliveryKey dedupe, HR fallback, and the incomplete-day emit
 * from the nightly reconciliation.
 *
 * One app per file: the Prisma client is a process singleton, closed by the
 * previous suite's afterAll. Order-dependent by design (shared seeded state).
 */
describe('Notifications events (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let empA1: TokenPairBody;
  let leaveTypeId: string;
  let approvedLeaveId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  async function attendanceService() {
    const { AttendanceService } =
      await import('../src/modules/attendance/attendance.service.js');
    return app.get(AttendanceService);
  }

  beforeAll(async () => {
    clock = createFakeClock('2026-01-05T00:30:00Z'); // Mon 08:30 Manila
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    empA1 = mintAccessToken(people.users.empA1.id, 'employee');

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
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: people.users.empA1.id,
        shiftTemplateId: template.body.id as string,
        effectiveFrom: '2026-01-05',
      })
      .expect(201);

    const type = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hr))
      .send({ name: 'Vacation', annualAllowance: 15, isPaid: true })
      .expect(201);
    leaveTypeId = type.body.id as string;

    const db = await getDb(app);
    await db.orm.public.LeaveLedger.create({
      employeeId: people.users.empA1.id,
      leaveTypeId,
      deltaDays: 15,
      reason: 'accrual',
      grantYear: 2026,
      requestId: null,
    });
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('leave.requested notifies the manager once, never the requester', async () => {
    const res = await http()
      .post('/api/v1/leave/requests')
      .set(bearer(empA1))
      .send({
        leaveTypeId,
        startDate: '2026-01-06',
        endDate: '2026-01-06',
        reason: 'Appointment',
      })
      .expect(201);
    approvedLeaveId = res.body.id as string;

    const db = await getDb(app);
    const managerRows = await db.orm.public.Notification.where({
      recipientId: people.users.mgrA.id,
    }).all();
    expect(
      managerRows.filter((r) => r.type === 'leave.requested'),
    ).toHaveLength(1);
    const selfRows = await db.orm.public.Notification.where({
      recipientId: people.users.empA1.id,
    }).all();
    expect(selfRows.filter((r) => r.type === 'leave.requested')).toHaveLength(0);
  });

  it('duplicate delivery inserts exactly one row (deliveryKey)', async () => {
    const events = app.get(EventEmitter2);
    const payload = {
      requestId: approvedLeaveId,
      employeeId: people.users.empA1.id,
      managerId: people.users.mgrA.id,
    };
    await events.emitAsync('leave.requested', payload);
    await events.emitAsync('leave.requested', payload);
    const db = await getDb(app);
    const rows = await db.orm.public.Notification.where({
      recipientId: people.users.mgrA.id,
    }).all();
    expect(rows.filter((r) => r.type === 'leave.requested')).toHaveLength(1);
  });

  it('leave.approved notifies the requester', async () => {
    await http()
      .patch(`/api/v1/leave/requests/${approvedLeaveId}/decide`)
      .set(bearer(mgrA))
      .send({ decision: 'approve' })
      .expect(200);
    const db = await getDb(app);
    const rows = await db.orm.public.Notification.where({
      recipientId: people.users.empA1.id,
    }).all();
    expect(rows.filter((r) => r.type === 'leave.approved')).toHaveLength(1);
  });

  it('leave.rejected notifies the requester', async () => {
    const created = await http()
      .post('/api/v1/leave/requests')
      .set(bearer(empA1))
      .send({
        leaveTypeId,
        startDate: '2026-01-07',
        endDate: '2026-01-07',
        reason: 'Trip',
      })
      .expect(201);
    await http()
      .patch(`/api/v1/leave/requests/${created.body.id}/decide`)
      .set(bearer(mgrA))
      .send({ decision: 'reject' })
      .expect(200);
    const db = await getDb(app);
    const rows = await db.orm.public.Notification.where({
      recipientId: people.users.empA1.id,
    }).all();
    expect(rows.filter((r) => r.type === 'leave.rejected')).toHaveLength(1);
  });

  it('requested falls back to HR/super_admin when the requester has no manager', async () => {
    const db = await getDb(app);
    await db.orm.public.Employee.where({ id: people.users.empA1.id }).update({
      managerId: null,
    });
    await http()
      .post('/api/v1/leave/requests')
      .set(bearer(empA1))
      .send({
        leaveTypeId,
        startDate: '2026-01-08',
        endDate: '2026-01-08',
        reason: 'No manager',
      })
      .expect(201);
    await db.orm.public.Employee.where({ id: people.users.empA1.id }).update({
      managerId: people.users.mgrA.id,
    });
    const hrRows = await db.orm.public.Notification.where({
      recipientId: people.users.hr.id,
    }).all();
    expect(hrRows.filter((r) => r.type === 'leave.requested')).toHaveLength(1);
    const superRows = await db.orm.public.Notification.where({
      recipientId: people.users.super.id,
    }).all();
    expect(superRows.filter((r) => r.type === 'leave.requested')).toHaveLength(1);
  });

  it('correction.requested notifies the manager; approval notifies the requester', async () => {
    clock.set('2026-01-08T00:30:00Z'); // filing window includes Jan 7
    const db = await getDb(app);
    await db.orm.public.Punch.create({
      employeeId: people.users.empA1.id,
      type: 'in',
      occurredAt: new Date('2026-01-07T01:00:00Z'),
      workDate: '2026-01-07',
      source: 'web',
      idempotencyKey: 'notif-seed-punch-1',
    });
    const created = await http()
      .post('/api/v1/corrections/requests')
      .set(bearer(empA1))
      .send({
        workDate: '2026-01-07',
        proposedOut: '2026-01-07T10:00:00Z',
        reason: 'Forgot clock out',
      })
      .expect(201);
    let rows = await db.orm.public.Notification.where({
      recipientId: people.users.mgrA.id,
    }).all();
    expect(rows.filter((r) => r.type === 'correction.requested')).toHaveLength(1);

    await http()
      .patch(`/api/v1/corrections/requests/${created.body.id}/decide`)
      .set(bearer(mgrA))
      .send({ decision: 'approve' })
      .expect(200);
    rows = await db.orm.public.Notification.where({
      recipientId: people.users.empA1.id,
    }).all();
    expect(rows.filter((r) => r.type === 'correction.approved')).toHaveLength(1);
  });

  it('nightly reconcile notifies once for an incomplete day, deduped on re-run', async () => {
    clock.set('2026-01-08T13:00:00Z'); // Thu 21:00 Manila, past cutoff
    await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(empA1))
      .send({ idempotencyKey: 'incomplete-in-1' })
      .expect(200);
    const att = await attendanceService();
    await att.reconcileDueDays(clock.now());
    await att.reconcileDueDays(clock.now());
    const db = await getDb(app);
    const rows = await db.orm.public.Notification.where({
      recipientId: people.users.empA1.id,
    }).all();
    expect(rows.filter((r) => r.type === 'attendance.incomplete')).toHaveLength(1);
  });
});
