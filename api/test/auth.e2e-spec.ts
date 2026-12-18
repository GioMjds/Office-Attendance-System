import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  loginAs,
  seedPeople,
  TEST_PASSWORD,
  type SeededPeople,
  type TokenPairBody,
} from './helpers/create-test-app.js';

/**
 * Auth e2e (M2): login, refresh rotation + reuse detection, logout,
 * deactivation. Runs against the real AppModule on the test database.
 *
 * Login-throttle budget: POST /auth/login is limited to 5/min per IP and
 * this suite shares one IP, so logins are counted deliberately —
 * hr + empA1 in beforeAll, wrong-password, unknown-email, and the
 * post-deactivation attempt = 5. Reuse tokens; do not add login calls
 * without removing another. Tests are order-dependent by design.
 */
describe('Auth (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let hrTokens: TokenPairBody;
  let empTokens: TokenPairBody;
  let wrongPasswordBody: { code?: string; message?: string };

  const http = () => request(app.getHttpServer());
  const refresh = (refreshToken: string) =>
    http().post('/api/v1/auth/refresh').send({ refreshToken });

  beforeAll(async () => {
    app = await createTestApp();
    people = await seedPeople(app);
    hrTokens = await loginAs(app, people.users.hr.email); // login #1
    empTokens = await loginAs(app, people.users.empA1.email); // login #2
  }, 60_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('login returns a Bearer token pair with the employee profile', () => {
    expect(hrTokens.tokenType).toBe('Bearer');
    expect(hrTokens.expiresIn).toBe(900); // JWT_ACCESS_TTL default 15m
    expect(hrTokens.accessToken).toEqual(expect.any(String));
    expect(hrTokens.accessToken.length).toBeGreaterThan(0);
    expect(hrTokens.refreshToken).toEqual(expect.any(String));
    expect(hrTokens.refreshToken.length).toBeGreaterThan(0);
    expect(hrTokens.accessToken).not.toBe(hrTokens.refreshToken);
    expect(hrTokens.employee).toEqual({
      id: people.users.hr.id,
      email: people.users.hr.email,
      firstName: 'Test',
      lastName: 'HR-1',
      role: 'hr',
    });
  });

  it('GET /auth/me returns the current employee for a valid access token', async () => {
    const res = await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${empTokens.accessToken}`)
      .expect(200);
    expect(res.body).toEqual({
      id: people.users.empA1.id,
      email: people.users.empA1.email,
      firstName: 'Test',
      lastName: 'EMP-A1',
      role: 'employee',
    });
  });

  it('GET /auth/me without a token is 401', async () => {
    const res = await http().get('/api/v1/auth/me').expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('a refresh token presented as a Bearer token is rejected', async () => {
    const res = await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${empTokens.refreshToken}`)
      .expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('login with a wrong password is 401 INVALID_CREDENTIALS', async () => {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: people.users.hr.email, password: 'WrongPass123!' })
      .expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
    wrongPasswordBody = res.body;
  }, 30_000);

  it('login with an unknown email gets the identical 401 body', async () => {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@test.local', password: TEST_PASSWORD })
      .expect(401);
    expect(res.body.code).toBe(wrongPasswordBody.code);
    expect(res.body.message).toBe(wrongPasswordBody.message);
  }, 30_000);

  it('logout with a garbage token still answers ok (idempotent)', async () => {
    const res = await http()
      .post('/api/v1/auth/logout')
      .send({ refreshToken: 'garbage-token' })
      .expect(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('refresh rotates: the old refresh token is spent, reuse revokes the family', async () => {
    const rotated = await refresh(empTokens.refreshToken).expect(200);
    expect(rotated.body.refreshToken).not.toBe(empTokens.refreshToken);
    expect(rotated.body.accessToken).toEqual(expect.any(String));

    const reused = await refresh(empTokens.refreshToken).expect(401);
    expect(reused.body.code).toBe('REFRESH_TOKEN_REUSED');

    // Family revoked on reuse: the freshly rotated token is dead too.
    const familyRevoked = await refresh(rotated.body.refreshToken).expect(401);
    expect(familyRevoked.body.code).toBe('REFRESH_TOKEN_REUSED');
  });

  it('logout revokes the refresh token', async () => {
    const rotated = await refresh(hrTokens.refreshToken).expect(200);
    await http()
      .post('/api/v1/auth/logout')
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(200);
    const res = await refresh(rotated.body.refreshToken).expect(401);
    expect(res.body.code).toBe('REFRESH_TOKEN_REUSED');
  });

  it('deactivation blocks login and kills the still-unexpired access token', async () => {
    await http()
      .post(`/api/v1/employees/${people.users.empA1.id}/deactivate`)
      .set('Authorization', `Bearer ${hrTokens.accessToken}`)
      .expect(200);

    const relogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: people.users.empA1.email, password: TEST_PASSWORD })
      .expect(401); // login #5 — the throttle budget ends here
    expect(relogin.body.code).toBe('ACCOUNT_DEACTIVATED');

    await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${empTokens.accessToken}`)
      .expect(401);
  }, 30_000);
});
