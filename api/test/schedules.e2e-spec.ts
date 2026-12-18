import { randomUUID } from 'node:crypto';
import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  loginAs,
  seedPeople,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Schedules e2e (M3): templates, assignments (overlap), holidays, permissions.
 * Login budget: 2 logins in beforeAll (hr, empA1) - reuse the tokens.
 */
describe('Schedules (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let hr: TokenPairBody;
  let empA1: TokenPairBody;
  let templateId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  beforeAll(async () => {
    app = await createTestApp();
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    empA1 = await loginAs(app, people.users.empA1.email);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('HR creates a shift template', async () => {
    const res = await http()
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
    templateId = res.body.id as string;
    expect(res.body.name).toBe('Regular');
  });

  it('duplicate template name → 409 SHIFT_TEMPLATE_NAME_TAKEN', async () => {
    const res = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Regular',
        startTime: '08:00',
        endTime: '17:00',
        crossesMidnight: false,
        graceMinutes: 0,
        breakMinutes: 0,
        workingDays: [1],
      })
      .expect(409);
    expect(res.body.code).toBe('SHIFT_TEMPLATE_NAME_TAKEN');
  });

  it('end before start without crossesMidnight → 422 SHIFT_TIMES_INCONSISTENT', async () => {
    const res = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({
        name: 'Broken',
        startTime: '18:00',
        endTime: '09:00',
        crossesMidnight: false,
        graceMinutes: 0,
        breakMinutes: 0,
        workingDays: [1],
      })
      .expect(422);
    expect(res.body.code).toBe('SHIFT_TIMES_INCONSISTENT');
  });

  it('employee cannot manage schedules → 403 PERMISSION_DENIED', async () => {
    const res = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(empA1))
      .send({
        name: 'Nope',
        startTime: '09:00',
        endTime: '18:00',
        crossesMidnight: false,
        graceMinutes: 0,
        breakMinutes: 0,
        workingDays: [1],
      })
      .expect(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('assignments: adjacent ranges OK, overlapping ranges rejected', async () => {
    const emp = people.users.empA2;
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: emp.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-01-05',
        effectiveTo: '2026-01-31',
      })
      .expect(201);
    // Adjacent (starts the day after the previous ends) is fine.
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: emp.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-02-01',
      })
      .expect(201);
    // Inside the first range → rejected.
    const overlap = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: emp.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-01-15',
        effectiveTo: '2026-01-20',
      })
      .expect(422);
    expect(overlap.body.code).toBe('SCHEDULE_OVERLAP');
    // Sharing the boundary day with the open assignment → rejected.
    const boundary = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: emp.id,
        shiftTemplateId: templateId,
        effectiveFrom: '2026-02-01',
      })
      .expect(422);
    expect(boundary.body.code).toBe('SCHEDULE_OVERLAP');
  });

  it('assignment with unknown employee → 422 EMPLOYEE_NOT_FOUND', async () => {
    const res = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({
        employeeId: randomUUID(),
        shiftTemplateId: templateId,
        effectiveFrom: '2026-01-05',
      })
      .expect(422);
    expect(res.body.code).toBe('EMPLOYEE_NOT_FOUND');
  });

  it('holidays: create, duplicate date → 409 HOLIDAY_DATE_TAKEN', async () => {
    await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({
        officeId: people.officeId,
        date: '2026-01-05',
        name: 'Observed holiday',
      })
      .expect(201);
    const dup = await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({
        officeId: people.officeId,
        date: '2026-01-05',
        name: 'Again',
      })
      .expect(409);
    expect(dup.body.code).toBe('HOLIDAY_DATE_TAKEN');
  });
});
