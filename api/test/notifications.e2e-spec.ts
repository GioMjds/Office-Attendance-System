import type { NestNodeApplication } from '@nestjs/platform-node';import request from 'supertest';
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
 * Notifications (P2.5) e2e — Task 2 API scope first (self-scoped list,
 * unread-count, mark-read, read-all; others' → 404; anonymous → 401;
 * payroll granted). Event/listener cases are appended by later tasks.
 *
 * Order-dependent by design (shared seeded state):
 *   empA1 seeded with 2 unread + 1 read; empA2 with 1 unread.
 *   mark-read test consumes one empA1 unread; read-all consumes the last.
 * Login budget: 2 (hr, empA1); everyone else minted.
 */
describe('Notifications API (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let clock: FakeClock;
  let hr: TokenPairBody;
  let empA1: TokenPairBody;
  let empA2: TokenPairBody;
  let payroll: TokenPairBody;
  let superAdmin: TokenPairBody;

  let empA1Unread1: string;
  let empA1Unread2: string;
  let empA2Unread: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  beforeAll(async () => {
    clock = createFakeClock('2026-01-05T00:30:00Z');
    app = await createTestApp(clock);
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    empA1 = await loginAs(app, people.users.empA1.email);
    empA2 = mintAccessToken(people.users.empA2.id, 'employee');
    payroll = mintAccessToken(people.users.payroll.id, 'payroll');
    superAdmin = mintAccessToken(people.users.super.id, 'super_admin');
    void hr;
    void superAdmin;

    const db = await getDb(app);
    const mk = (
      recipientId: string,
      deliveryKey: string,
      readAt: Date | null,
    ) =>
      db.orm.public.Notification.create({
        recipientId,
        type: 'leave.requested',
        payload: { requestId: '11111111-1111-4111-8111-111111111111' },
        deliveryKey,
        readAt,
      });
    const u1 = await mk(people.users.empA1.id, 'test-api-empA1-1', null);
    const u2 = await mk(people.users.empA1.id, 'test-api-empA1-2', null);
    await mk(
      people.users.empA1.id,
      'test-api-empA1-3',
      new Date('2026-01-05T01:00:00Z'),
    );
    const other = await mk(
      people.users.empA2.id,
      'test-api-empA2-1',
      null,
    );
    empA1Unread1 = u1.id;
    empA1Unread2 = u2.id;
    empA2Unread = other.id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('list: own notifications only, paginated, newest first', async () => {
    const res = await http()
      .get('/api/v1/notifications')
      .set(bearer(empA1))
      .expect(200);
    expect(res.body.total).toBe(3);
    expect(res.body.items).toHaveLength(3);
    for (const item of res.body.items) {
      expect(item.recipientId).toBe(people.users.empA1.id);
    }
    const created = res.body.items.map(
      (i: { createdAt: string }) => i.createdAt,
    );
    expect(created).toEqual([...created].sort().reverse());

    const page = await http()
      .get('/api/v1/notifications?page=1&limit=2')
      .set(bearer(empA1))
      .expect(200);
    expect(page.body.items).toHaveLength(2);
    expect(page.body.total).toBe(3);
  });

  it('unread-count: per-recipient counts, payroll granted (own empty inbox)', async () => {
    const mine = await http()
      .get('/api/v1/notifications/unread-count')
      .set(bearer(empA1))
      .expect(200);
    expect(mine.body.unreadCount).toBe(2);

    const other = await http()
      .get('/api/v1/notifications/unread-count')
      .set(bearer(empA2))
      .expect(200);
    expect(other.body.unreadCount).toBe(1);

    const payrollRes = await http()
      .get('/api/v1/notifications/unread-count')
      .set(bearer(payroll))
      .expect(200);
    expect(payrollRes.body.unreadCount).toBe(0);
  });

  it('mark-read: own notification flips readAt; repeat is idempotent', async () => {
    const first = await http()
      .patch(`/api/v1/notifications/${empA1Unread1}/read`)
      .set(bearer(empA1))
      .expect(200);
    expect(first.body.readAt).not.toBeNull();

    const again = await http()
      .patch(`/api/v1/notifications/${empA1Unread1}/read`)
      .set(bearer(empA1))
      .expect(200);
    expect(again.body.readAt).toBe(first.body.readAt);
  });

  it('mark-read: someone else’s or unknown id → 404 (existence hidden)', async () => {
    const others = await http()
      .patch(`/api/v1/notifications/${empA2Unread}/read`)
      .set(bearer(empA1))
      .expect(404);
    expect(others.body.code).toBe('NOTIFICATION_NOT_FOUND');

    const unknown = await http()
      .patch(
        '/api/v1/notifications/22222222-2222-4222-8222-222222222222/read',
      )
      .set(bearer(empA1))
      .expect(404);
    expect(unknown.body.code).toBe('NOTIFICATION_NOT_FOUND');
  });

  it('read-all: marks only own remaining unread; others unaffected', async () => {
    const res = await http()
      .post('/api/v1/notifications/read-all')
      .set(bearer(empA1))
      .expect(200);
    expect(res.body.updated).toBe(1); // one unread remained after mark-read test

    const mine = await http()
      .get('/api/v1/notifications/unread-count')
      .set(bearer(empA1))
      .expect(200);
    expect(mine.body.unreadCount).toBe(0);

    const other = await http()
      .get('/api/v1/notifications/unread-count')
      .set(bearer(empA2))
      .expect(200);
    expect(other.body.unreadCount).toBe(1);
    expect(empA1Unread2).toBeTruthy();
  });

  it('anonymous → 401', async () => {
    await http().get('/api/v1/notifications').expect(401);
    await http().get('/api/v1/notifications/unread-count').expect(401);
  });
});
