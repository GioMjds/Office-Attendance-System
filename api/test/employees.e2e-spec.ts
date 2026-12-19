import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  loginAs,
  refreshCookieHeader,
  seedPeople,
  type LoginTokens,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Employees/offices/departments e2e (M2): HR CRUD, scoped reads
 * (self / team / all), manager-cycle validation, and audit rows.
 * Runs against the real AppModule on the test database.
 *
 * Login-throttle budget: 4 logins in beforeAll (hr, mgrA, empA1, payroll);
 * tokens are reused — no further logins in this suite. Tests mutate shared
 * seeded state and are order-dependent by design (scope lists are asserted
 * before the create/patch tests change the org chart).
 */
describe('Employees (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let hr: TokenPairBody;
  let mgrA: TokenPairBody;
  let empA1: LoginTokens;
  let payroll: TokenPairBody;
  let createdId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (tokens: TokenPairBody) => ({
    Authorization: `Bearer ${tokens.accessToken}`,
  });

  async function auditRowsFor(entityId: string) {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    const rows = await app
      .get(PrismaService)
      .db.orm.public.AuditLog.where({ entityId })
      .all();
    return rows;
  }

  beforeAll(async () => {
    app = await createTestApp();
    people = await seedPeople(app);
    hr = await loginAs(app, people.users.hr.email);
    mgrA = await loginAs(app, people.users.mgrA.email);
    empA1 = await loginAs(app, people.users.empA1.email);
    payroll = await loginAs(app, people.users.payroll.email);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('rejects unauthenticated reads with 401', async () => {
    const res = await http().get('/api/v1/employees').expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('denies employee role on create with 403 PERMISSION_DENIED', async () => {
    const res = await http()
      .post('/api/v1/employees')
      .set(bearer(empA1))
      .send({
        email: 'nope@test.local',
        password: 'CreatedPass123!',
        employeeNo: 'NOPE-1',
        firstName: 'No',
        lastName: 'Pe',
        hireDate: '2026-01-05',
        officeId: people.officeId,
      })
      .expect(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('scoped reads: employee sees only self (404 for others)', async () => {
    await http()
      .get(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(empA1))
      .expect(200);
    const res = await http()
      .get(`/api/v1/employees/${people.users.empA2.id}`)
      .set(bearer(empA1))
      .expect(404);
    expect(res.body.code).toBe('EMPLOYEE_NOT_FOUND');
  });

  it('scoped reads: manager sees self + direct reports only', async () => {
    await http()
      .get(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(mgrA))
      .expect(200);
    const otherTeam = await http()
      .get(`/api/v1/employees/${people.users.empB1.id}`)
      .set(bearer(mgrA))
      .expect(404);
    expect(otherTeam.body.code).toBe('EMPLOYEE_NOT_FOUND');

    const list = await http()
      .get('/api/v1/employees')
      .set(bearer(mgrA))
      .expect(200);
    const ids = (list.body.items as { id: string }[]).map((e) => e.id).sort();
    expect(ids).toEqual(
      [
        people.users.mgrA.id,
        people.users.empA1.id,
        people.users.empA2.id,
      ].sort(),
    );
  });

  it('scoped reads: payroll sees only self; employee list is just self', async () => {
    await http()
      .get(`/api/v1/employees/${people.users.payroll.id}`)
      .set(bearer(payroll))
      .expect(200);
    await http()
      .get(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(payroll))
      .expect(404);

    const empList = await http()
      .get('/api/v1/employees')
      .set(bearer(empA1))
      .expect(200);
    expect(empList.body.total).toBe(1);
    expect(empList.body.items[0].id).toBe(people.users.empA1.id);
  });

  it('offices/departments: readable by employees, manageable by HR, unique names', async () => {
    const offices = await http()
      .get('/api/v1/offices')
      .set(bearer(empA1))
      .expect(200);
    expect(
      (offices.body.items as { name: string }[]).map((o) => o.name),
    ).toContain('Test HQ');

    const created = await http()
      .post('/api/v1/offices')
      .set(bearer(hr))
      .send({ name: 'Branch Office', timezone: 'Asia/Manila' })
      .expect(201);
    expect(created.body).toMatchObject({
      name: 'Branch Office',
      timezone: 'Asia/Manila',
    });

    const dupOffice = await http()
      .post('/api/v1/offices')
      .set(bearer(hr))
      .send({ name: 'Branch Office', timezone: 'Asia/Manila' })
      .expect(409);
    expect(dupOffice.body.code).toBe('OFFICE_NAME_TAKEN');

    const dept = await http()
      .post('/api/v1/departments')
      .set(bearer(hr))
      .send({ name: 'Support', officeId: created.body.id })
      .expect(201);
    expect(dept.body).toMatchObject({
      name: 'Support',
      officeId: created.body.id,
    });

    const dupDept = await http()
      .post('/api/v1/departments')
      .set(bearer(hr))
      .send({ name: 'Support', officeId: created.body.id })
      .expect(409);
    expect(dupDept.body.code).toBe('DEPARTMENT_NAME_TAKEN');
  });

  it('HR creates an employee (201, no passwordHash leak) + employee.created audit', async () => {
    const res = await http()
      .post('/api/v1/employees')
      .set(bearer(hr))
      .send({
        email: 'new.hire@test.local',
        password: 'CreatedPass123!',
        employeeNo: 'NEW-1',
        firstName: 'New',
        lastName: 'Hire',
        role: 'employee',
        hireDate: '2026-01-05',
        officeId: people.officeId,
        departmentId: people.deptAId,
        managerId: people.users.mgrA.id,
      })
      .expect(201);
    createdId = res.body.id;
    expect(res.body).toMatchObject({
      email: 'new.hire@test.local',
      role: 'employee',
      status: 'active',
      managerId: people.users.mgrA.id,
    });
    expect(res.body.passwordHash).toBeUndefined();
    expect(res.body.password).toBeUndefined();

    const rows = await auditRowsFor(createdId);
    const created = rows.find((r) => r.action === 'employee.created');
    expect(created).toBeDefined();
    expect(created?.actorId).toBe(people.users.hr.id);
    expect(created?.after).toMatchObject({
      email: 'new.hire@test.local',
      role: 'employee',
    });
  }, 30_000);

  it('creating with a duplicate email is 409 EMAIL_TAKEN', async () => {
    const res = await http()
      .post('/api/v1/employees')
      .set(bearer(hr))
      .send({
        email: 'new.hire@test.local',
        password: 'CreatedPass123!',
        employeeNo: 'NEW-2',
        firstName: 'Copy',
        lastName: 'Cat',
        hireDate: '2026-01-05',
        officeId: people.officeId,
      })
      .expect(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  }, 30_000);

  it('self-manager assignment is 422 SELF_MANAGER', async () => {
    const res = await http()
      .patch(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(hr))
      .send({ managerId: people.users.empA1.id })
      .expect(422);
    expect(res.body.code).toBe('SELF_MANAGER');
  });

  it('assigning a descendant as manager is 422 MANAGER_CYCLE', async () => {
    const res = await http()
      .patch(`/api/v1/employees/${people.users.mgrA.id}`)
      .set(bearer(hr))
      .send({ managerId: people.users.empA1.id })
      .expect(422);
    expect(res.body.code).toBe('MANAGER_CYCLE');
  });

  it('valid manager reassignment succeeds and writes employee.manager_changed audit', async () => {
    const res = await http()
      .patch(`/api/v1/employees/${people.users.empA1.id}`)
      .set(bearer(hr))
      .send({ managerId: people.users.mgrB.id })
      .expect(200);
    expect(res.body.managerId).toBe(people.users.mgrB.id);

    const rows = await auditRowsFor(people.users.empA1.id);
    const changed = rows.find((r) => r.action === 'employee.manager_changed');
    expect(changed).toBeDefined();
    expect(changed?.before).toEqual({ managerId: people.users.mgrA.id });
    expect(changed?.after).toEqual({ managerId: people.users.mgrB.id });
  });

  it('role change succeeds and writes employee.role_changed audit', async () => {
    const res = await http()
      .patch(`/api/v1/employees/${people.users.empA2.id}`)
      .set(bearer(hr))
      .send({ role: 'manager' })
      .expect(200);
    expect(res.body.role).toBe('manager');

    const rows = await auditRowsFor(people.users.empA2.id);
    const changed = rows.find((r) => r.action === 'employee.role_changed');
    expect(changed).toBeDefined();
    expect(changed?.before).toEqual({ role: 'employee' });
    expect(changed?.after).toEqual({ role: 'manager' });
  });

  it('deactivate revokes refresh tokens + writes status audit; reactivate restores', async () => {
    const res = await http()
      .post(`/api/v1/employees/${people.users.empA1.id}/deactivate`)
      .set(bearer(hr))
      .expect(200);
    expect(res.body.status).toBe('inactive');

    const refreshRes = await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookieHeader(empA1.refreshToken))
      .expect(401);
    expect(refreshRes.body.code).toBe('REFRESH_TOKEN_REUSED');

    const rows = await auditRowsFor(people.users.empA1.id);
    const changed = rows.find((r) => r.action === 'employee.status_changed');
    expect(changed).toBeDefined();
    expect(changed?.before).toEqual({ status: 'active' });
    expect(changed?.after).toEqual({ status: 'inactive' });

    const back = await http()
      .post(`/api/v1/employees/${people.users.empA1.id}/reactivate`)
      .set(bearer(hr))
      .expect(200);
    expect(back.body.status).toBe('active');
    expect(createdId).toEqual(expect.any(String));
  });

  it('HR cannot create a super_admin (403 SUPER_ADMIN_ROLE_REQUIRED)', async () => {
    const res = await http()
      .post('/api/v1/employees')
      .set(bearer(hr))
      .send({
        email: 'wannabe-admin@test.local',
        password: 'CreatedPass123!',
        employeeNo: 'WANNABE-1',
        firstName: 'Wannabe',
        lastName: 'Admin',
        role: 'super_admin',
        hireDate: '2026-01-05',
        officeId: people.officeId,
      })
      .expect(403);
    expect(res.body.code).toBe('SUPER_ADMIN_ROLE_REQUIRED');
  });

  it('HR cannot promote an employee to super_admin (403)', async () => {
    const res = await http()
      .patch(`/api/v1/employees/${people.users.empA2.id}`)
      .set(bearer(hr))
      .send({ role: 'super_admin' })
      .expect(403);
    expect(res.body.code).toBe('SUPER_ADMIN_ROLE_REQUIRED');
  });
});
