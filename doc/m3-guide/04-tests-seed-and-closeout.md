# M3 manual coding guide — 04: fake clock, e2e suites, seed, closeout

## 1. Fake clock in the e2e harness

Edit `api/test/helpers/create-test-app.ts` in three places. (The file's
header warns against static `src/` imports because they capture the dev
`DATABASE_URL` at import time — `clock.service.ts` imports only
`@nestjs/common`, so it is safe; the comment below says so.)

**a) Add the import** after the supertest import:

```ts
// Safe static import: ClockService depends only on @nestjs/common and
// never reaches prisma/db.ts (see header warning above).
import { ClockService } from '../../src/common/time/clock.service.js';
```

**b) Add the fake clock** right before `export async function createTestApp`:

```ts
export interface FakeClock {
  now(): Date;
  set(iso: string): void;
}

/** Mutable ClockService stand-in for time-travel e2e tests. */
export function createFakeClock(initialIso: string): FakeClock {
  let current = new Date(initialIso);
  return {
    now: () => new Date(current.getTime()),
    set: (iso: string) => {
      current = new Date(iso);
    },
  };
}
```

**c) Accept + override.** Change the signature to
`createTestApp(clock?: FakeClock)` and replace

```ts
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
```

with

```ts
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (clock) builder.overrideProvider(ClockService).useValue(clock);
  const moduleRef = await builder.compile();
```

✅ Checkpoint: `bun run build` still passes (test files aren't in the build,
but `bunx tsc --noEmit` if you use it should stay clean).

## 2. `api/test/schedules.e2e-spec.ts`

```ts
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

/** Schedules e2e (M3): templates, assignments (overlap), holidays, permissions. */
describe('Schedules (e2e)', () => {
  let app: NestNodeApplication;
  let people: SeededPeople;
  let hr: TokenPairBody;
  let empA1: TokenPairBody;
  let templateId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (t: TokenPairBody) => ({ Authorization: `Bearer ${t.accessToken}` });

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
      .send({ employeeId: emp.id, shiftTemplateId: templateId, effectiveFrom: '2026-01-05', effectiveTo: '2026-01-31' })
      .expect(201);
    // Adjacent (starts the day after the previous ends) is fine.
    await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({ employeeId: emp.id, shiftTemplateId: templateId, effectiveFrom: '2026-02-01' })
      .expect(201);
    // Inside the first range → rejected.
    const overlap = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({ employeeId: emp.id, shiftTemplateId: templateId, effectiveFrom: '2026-01-15', effectiveTo: '2026-01-20' })
      .expect(422);
    expect(overlap.body.code).toBe('SCHEDULE_OVERLAP');
    // Sharing the boundary day with the open assignment → rejected.
    const boundary = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({ employeeId: emp.id, shiftTemplateId: templateId, effectiveFrom: '2026-02-01' })
      .expect(422);
    expect(boundary.body.code).toBe('SCHEDULE_OVERLAP');
  });

  it('assignment with unknown employee → 422 EMPLOYEE_NOT_FOUND', async () => {
    const res = await http()
      .post('/api/v1/schedules/assignments')
      .set(bearer(hr))
      .send({ employeeId: randomUUID(), shiftTemplateId: templateId, effectiveFrom: '2026-01-05' })
      .expect(422);
    expect(res.body.code).toBe('EMPLOYEE_NOT_FOUND');
  });

  it('holidays: create, duplicate date → 409 HOLIDAY_DATE_TAKEN', async () => {
    await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({ officeId: people.officeId, date: '2026-01-05', name: 'Observed holiday' })
      .expect(201);
    const dup = await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hr))
      .send({ officeId: people.officeId, date: '2026-01-05', name: 'Again' })
      .expect(409);
    expect(dup.body.code).toBe('HOLIDAY_DATE_TAKEN');
  });
});
```

✅ Checkpoint: `bunx vitest run --config ./vitest.config.e2e.ts test/schedules.e2e-spec.ts`
(or the full `bun run test:e2e` later). Login budget: 2 logins — fine.

## 3. `api/test/attendance.e2e-spec.ts`

Order-dependent by design (shared seeded state, like the employees suite).
All times are UTC instants; Manila is UTC+8 (09:00 local = 01:00Z).
2026-01-05 is a Monday. Login budget: 4 (hr, mgrA, empA1, empA2).

```ts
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
  const bearer = (t: TokenPairBody) => ({ Authorization: `Bearer ${t.accessToken}` });

  async function auditRowsFor(entityId: string) {
    const { PrismaService } = await import('../src/database/prisma.service.js');
    return app.get(PrismaService).db.orm.public.AuditLog.where({ entityId }).all();
  }

  async function getAttendanceService() {
    const { AttendanceService } = await import('../src/modules/attendance/attendance.service.js');
    return app.get(AttendanceService);
  }

  const punch = async (t: TokenPairBody, kind: 'clock-in' | 'clock-out', key: string) =>
    http().post(`/api/v1/attendance/${kind}`).set(bearer(t)).send({ idempotencyKey: key });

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
      .send({ name: 'Regular', startTime: '09:00', endTime: '18:00', crossesMidnight: false, graceMinutes: 10, breakMinutes: 60, workingDays: [1, 2, 3, 4, 5] })
      .expect(201);
    const night = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hr))
      .send({ name: 'Night', startTime: '22:00', endTime: '06:00', crossesMidnight: true, graceMinutes: 0, breakMinutes: 0, workingDays: [1] })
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
    const second = await punch(empA1, 'clock-in', 'dup-1').expect(200);
    expect(second.body.punch.id).toBe(first.body.punch.id);
    const list = await http()
      .get(`/api/v1/attendance/punches?employeeId=${people.users.empA1.id}&workDate=2026-01-06`)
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
  });

  it('scenario 7: scope — manager sees reports, strangers get 404', async () => {
    const own = await http()
      .get(`/api/v1/attendance/days/${people.users.empA1.id}/2026-01-05`)
      .set(bearer(mgrA))
      .expect(200);
    expect(own.body.status).toBe('late');
    const stranger = await http()
      .get(`/api/v1/attendance/days/${people.users.empA2.id}/2026-01-05`)
      .set(bearer(mgrA))
      .expect(404);
    expect(stranger.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
    const crossEmployee = await http()
      .get(`/api/v1/attendance/days/${people.users.empA2.id}/2026-01-05`)
      .set(bearer(empA1))
      .expect(404);
    expect(crossEmployee.body.code).toBe('ATTENDANCE_DAY_NOT_FOUND');
  });

  it('unscheduled day (Saturday) clock-in → 422 NO_SCHEDULE_FOR_DATE', async () => {
    clock.set('2026-01-10T01:00:00Z'); // Sat 09:00 Manila
    const res = await punch(empA1, 'clock-in', 'sat-1');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('NO_SCHEDULE_FOR_DATE');
  });

  it('HR adjustment recomputes the day and writes an audit row', async () => {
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
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const list = await http()
      .get(`/api/v1/attendance/punches?employeeId=${people.users.empA1.id}&workDate=2026-01-08`)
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
      .get(`/api/v1/attendance/days?employeeId=${people.users.mgrA.id}&from=2026-01-08&to=2026-01-08`)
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
});
```

✅ Checkpoint: `bun run test:e2e` — all suites green (auth, employees,
schedules, attendance).

## 4. Seed extension

Replace `api/src/database/seed.ts` with this complete file (the old content
plus M3 additions: default shift template, one demo employee, assignments
for the admin and the demo employee — all idempotent):

```ts
import argon2 from 'argon2';
import { db } from '../../prisma/db.js';

/**
 * Dev seed: one office (+ timezone), two departments, one HR admin,
 * the default day shift, and one demo employee with assignments.
 * Idempotent — re-running only fills gaps, never duplicates or resets rows
 * that already exist. Run with `bun run seed`.
 *
 * Overrides (env): SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (dev only — change
 * before any shared use), SEED_OFFICE_TIMEZONE.
 */
const ADMIN_EMAIL = (
  process.env['SEED_ADMIN_EMAIL'] ?? 'hr@oas.local'
).toLowerCase();
const ADMIN_PASSWORD = process.env['SEED_ADMIN_PASSWORD'] ?? 'ChangeMe123!';
const OFFICE_NAME = 'Head Office';
const OFFICE_TIMEZONE = process.env['SEED_OFFICE_TIMEZONE'] ?? 'Asia/Manila';
const DEMO_EMAIL = 'employee@oas.local';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

async function ensureAssignment(employeeId: string, shiftTemplateId: string): Promise<void> {
  const existing = await db.orm.public.ScheduleAssignment.where({ employeeId }).first();
  if (!existing)
    await db.orm.public.ScheduleAssignment.create({
      employeeId,
      shiftTemplateId,
      effectiveFrom: '2026-01-05',
      effectiveTo: null,
    });
}

async function main(): Promise<void> {
  const office =
    (await db.orm.public.Office.where((o) => o.name.eq(OFFICE_NAME)).first()) ??
    (await db.orm.public.Office.create({
      name: OFFICE_NAME,
      timezone: OFFICE_TIMEZONE,
    }));

  const departmentIds = new Map<string, string>();
  for (const name of ['Administration', 'Operations']) {
    const existing = await db.orm.public.Department.where({
      officeId: office.id,
      name,
    }).first();
    const dept =
      existing ??
      (await db.orm.public.Department.create({ name, officeId: office.id }));
    departmentIds.set(name, dept.id);
  }

  const existingAdmin = await db.orm.public.Employee.where((e) =>
    e.email.eq(ADMIN_EMAIL),
  ).first();
  let adminId: string;
  if (!existingAdmin) {
    const admin = await db.orm.public.Employee.create({
      email: ADMIN_EMAIL,
      passwordHash: await argon2.hash(ADMIN_PASSWORD, ARGON_OPTIONS),
      employeeNo: 'HR-001',
      firstName: 'Harriet',
      lastName: 'Reyes',
      role: 'hr',
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: departmentIds.get('Administration') ?? null,
      managerId: null,
    });
    adminId = admin.id;
    console.log(
      `Seeded HR admin ${ADMIN_EMAIL} (office "${OFFICE_NAME}", tz ${OFFICE_TIMEZONE}).`,
    );
  } else {
    adminId = existingAdmin.id;
    console.log(`HR admin ${ADMIN_EMAIL} already exists — nothing changed.`);
  }

  // Default day shift (09:00–18:00 Manila wall-clock, Mon–Fri, 10m grace).
  const templateName = 'Regular (09:00-18:00)';
  const template =
    (await db.orm.public.ShiftTemplate.where({ name: templateName }).first()) ??
    (await db.orm.public.ShiftTemplate.create({
      name: templateName,
      startTime: '09:00',
      endTime: '18:00',
      crossesMidnight: false,
      graceMinutes: 10,
      breakMinutes: 60,
      workingDays: [1, 2, 3, 4, 5],
      active: true,
    }));

  // Demo employee reporting to the HR admin.
  const existingDemo = await db.orm.public.Employee.where((e) =>
    e.email.eq(DEMO_EMAIL),
  ).first();
  let demoId: string;
  if (!existingDemo) {
    const demo = await db.orm.public.Employee.create({
      email: DEMO_EMAIL,
      passwordHash: await argon2.hash(ADMIN_PASSWORD, ARGON_OPTIONS),
      employeeNo: 'EMP-001',
      firstName: 'Demo',
      lastName: 'Employee',
      role: 'employee',
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: departmentIds.get('Operations') ?? null,
      managerId: adminId,
    });
    demoId = demo.id;
    console.log(`Seeded demo employee ${DEMO_EMAIL}.`);
  } else {
    demoId = existingDemo.id;
    console.log(`Demo employee ${DEMO_EMAIL} already exists — nothing changed.`);
  }

  await ensureAssignment(adminId, template.id);
  await ensureAssignment(demoId, template.id);
  console.log('Seed assignments ensured.');
}

main()
  .then(async () => {
    await db.close();
  })
  .catch(async (err) => {
    console.error(err);
    await db.close();
    process.exitCode = 1;
  });
```

✅ Checkpoint: `bun run seed` twice — second run changes nothing. Log in as
`employee@oas.local` / `ChangeMe123!`, clock in, and read your day back:
`GET /api/v1/attendance/days/:yourId/:todayLocalDate`.

## 5. Closeout

```powershell
bun run test        # unit (calculator, shift-window, overlap, + all previous)
bun run test:e2e    # schedules + attendance + pre-existing suites
bun run build
bun run lint
```

Then update `doc/05-implementation-plan.md`: mark M3 done under "Current
status" with the test counts, in the same style as the M2 entry. (README
demo credentials land in M6.)

Definition of done for your M3 (plan §11): no contract change needed; every
route has `@RequirePermission` + scope; domain logic pure and unit-tested;
concurrency + idempotency + scenarios 1–4/7 tested; adjustment audited in-tx;
stable codes asserted in e2e; CI-equivalent commands above all green.

## 6. Troubleshooting (the mistakes you are most likely to hit)

| Symptom | Cause / fix |
| --- | --- |
| Row mapper param types reject the ORM row (e.g. branded time strings) | Drop your explicit parameter annotation (`function mapX(row)`) and let TS infer, exactly as the compiler suggests. |
| `update(patch)` typing error | Type the patch with optional known fields (departments service style) instead of `Record<string, unknown>`. |
| `z.iso.datetime` not found | Use `z.string().datetime()` on your installed Zod version. |
| `.all()` needs a chain first | Prefix with `.orderBy((x) => x.id.asc())` — used in a couple of places in part 03. |
| `resolveSchedule` union-source type error (`tx ?? db`) | Give `resolveSchedule` a tx-required body and a thin public wrapper, or type the source param as the tx type and always pass tx from attendance (nightly already does its own tx). |
| `existing.shift` property access errors | Cast once: `existing.shift as ShiftSnapshotRow` (part 03 already does this). |
| Login `429` in e2e | The login route is throttled (5/min). Reuse the `beforeAll` tokens; never log in inside a test. |
| Fake clock has no effect | `overrideProvider` must run before `compile()` (part 04.1c) and the token must be the same `ClockService` class your modules register. |
| One e2e test failing breaks later ones | Suites are order-dependent by design (shared seeded state). Fix in order; don't reorder casually. |
| `SCHEDULE_OVERLAP` where you expected the adjacent case to pass | Ranges are inclusive — `…Jan 31` + `Feb 1…` is fine, `…Jan 31` + `Jan 31…` overlaps. Your part-01 spec pins this. |
