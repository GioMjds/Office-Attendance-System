import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import argon2 from 'argon2';
import {
  createFakeClock,
  createTestApp,
  mintAccessToken,
  TEST_PASSWORD,
  type FakeClock,
  type TokenPairBody,
} from './helpers/create-test-app.js';
import { bearer, getDb } from './helpers/m5-e2e.js';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

const HOLIDAY = '2026-02-12';

interface ScenarioEmployee {
  id: string;
  employeeNo: string;
  token: TokenPairBody;
  shift: 'day' | 'night';
  absentDates: ReadonlySet<string>;
  lateInLocal: Readonly<Record<string, string>>;
}

interface ExpectedRow {
  employeeNo: string;
  employeeName: string;
  scheduledDays: number;
  present: number;
  late: number;
  absent: number;
  sick: number;
  vacation: number;
  workedMinutes: number;
}

const EXPECTED_ROWS: ExpectedRow[] = [
  { employeeNo: 'EMP-001', employeeName: 'Ana Cruz', scheduledDays: 19, present: 17, late: 0, absent: 0, sick: 0, vacation: 2, workedMinutes: 17 * 540 },
  { employeeNo: 'EMP-002', employeeName: 'Ben Aquino', scheduledDays: 19, present: 17, late: 1, absent: 1, sick: 0, vacation: 0, workedMinutes: 17 * 540 + 525 },
  { employeeNo: 'EMP-003', employeeName: 'Cora Diaz', scheduledDays: 19, present: 16, late: 0, absent: 2, sick: 1, vacation: 0, workedMinutes: 16 * 540 },
  { employeeNo: 'EMP-004', employeeName: 'Dan Flores', scheduledDays: 19, present: 19, late: 0, absent: 0, sick: 0, vacation: 0, workedMinutes: 19 * 540 },
  { employeeNo: 'EMP-005', employeeName: 'Eva Garcia', scheduledDays: 19, present: 17, late: 2, absent: 0, sick: 0, vacation: 0, workedMinutes: 17 * 540 + 2 * 525 },
  { employeeNo: 'EMP-006', employeeName: 'Finn Hernandez', scheduledDays: 19, present: 16, late: 0, absent: 3, sick: 0, vacation: 0, workedMinutes: 16 * 540 },
  { employeeNo: 'EMP-007', employeeName: 'Gia Mendoza', scheduledDays: 19, present: 16, late: 0, absent: 0, sick: 0, vacation: 3, workedMinutes: 16 * 540 },
  { employeeNo: 'EMP-008', employeeName: 'Hugo Navarro', scheduledDays: 19, present: 19, late: 0, absent: 0, sick: 0, vacation: 0, workedMinutes: 19 * 540 },
  { employeeNo: 'EMP-009', employeeName: 'Ivy Ocampo', scheduledDays: 15, present: 15, late: 0, absent: 0, sick: 0, vacation: 0, workedMinutes: 15 * 480 },
  { employeeNo: 'EMP-010', employeeName: 'Jay Pascual', scheduledDays: 15, present: 13, late: 1, absent: 1, sick: 0, vacation: 0, workedMinutes: 13 * 480 + 460 },
];

const EXPECTED_CSV = [
  'employee_no,employee_name,scheduled_days,present,late,absent,leave_sick_leave,leave_vacation,worked_hours',
  ...EXPECTED_ROWS.map(
    (r) =>
      `${r.employeeNo},${r.employeeName},${r.scheduledDays},${r.present},${r.late},${r.absent},${r.sick},${r.vacation},${(r.workedMinutes / 60).toFixed(2)}`,
  ),
].join('\n') + '\n';

const LEAVE_PLAN: Record<string, readonly [string, string]> = {
  'EMP-001': ['2026-02-09', '2026-02-10'],
  'EMP-003': ['2026-02-18', '2026-02-18'],
  'EMP-007': ['2026-02-16', '2026-02-18'],
};

const ABSENT_PLAN: Record<string, readonly string[]> = {
  'EMP-002': ['2026-02-20'],
  'EMP-003': ['2026-02-04', '2026-02-25'],
  'EMP-006': ['2026-02-03', '2026-02-16', '2026-02-26'],
  'EMP-010': ['2026-02-17'],
};

const LATE_PLAN: Record<string, Record<string, string>> = {
  'EMP-002': { '2026-02-10': '09:15' },
  'EMP-005': { '2026-02-11': '09:15', '2026-02-19': '09:15' },
  'EMP-010': { '2026-02-24': '22:20' },
};

function manilaToUtcIso(date: string, hhmm: string, plusDays = 0): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + plusDays, hh! - 8, mm!)).toISOString();
}

function februaryDates(): string[] {
  const dates: string[] = [];
  for (let day = 1; day <= 28; day += 1) {
    dates.push(`2026-02-${String(day).padStart(2, '0')}`);
  }
  return dates;
}

function weekdayOf(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day; // ISO weekday: Mon=1 … Sun=7
}

function isOnLeave(employeeNo: string, date: string): boolean {
  const range = LEAVE_PLAN[employeeNo];
  return range !== undefined && date >= range[0] && date <= range[1];
}

describe('Full-month scenario (e2e, M6)', () => {
  let app: NestNodeApplication;
  let clock: FakeClock;
  let hrToken: TokenPairBody;
  let mgrTokens: Record<string, TokenPairBody>;
  let payrollToken: TokenPairBody;
  let employees: ScenarioEmployee[];
  let byEmployeeNo: Map<string, ScenarioEmployee>;
  let vacationTypeId: string;
  let sickTypeId: string;
  let periodId: string;

  const http = () => request(app.getHttpServer());

  async function reconcileDueDays(): Promise<void> {
    const { AttendanceService } =
      await import('../src/modules/attendance/attendance.service.js');
    await app.get(AttendanceService).reconcileDueDays(clock.now());
  }

  async function punch(
    employee: ScenarioEmployee,
    kind: 'clock-in' | 'clock-out',
    atUtcIso: string,
  ) {
    clock.set(atUtcIso);
    const fid = employee.employeeNo;
    const res = await http()
      .post(`/api/v1/attendance/${kind}`)
      .set(bearer(employee.token))
      .send({ idempotencyKey: `scn-${fid}-${kind}-${atUtcIso}` })
      .expect(200);
    return res.body as { day: { workDate: string; status: string } };
  }

  beforeAll(async () => {
    clock = createFakeClock('2026-02-01T01:00:00Z'); // Sun 09:00 Manila
    // The punch loop hits clock-in/clock-out hundreds of times — far past
    // the per-route 60/min production throttle, which is a guard for real
    // traffic, not for a bulk fixture. Relax it for this suite only.
    app = await createTestApp(clock, { relaxThrottler: true });
    const db = await getDb(app);
    const passwordHash = await argon2.hash(TEST_PASSWORD, ARGON_OPTIONS);

    const office = await db.orm.public.Office.create({
      name: 'Scenario HQ',
      timezone: 'Asia/Manila',
    });
    const dept = await db.orm.public.Department.create({
      name: 'Operations',
      officeId: office.id,
    });

    const mk = (
      email: string,
      employeeNo: string,
      firstName: string,
      lastName: string,
      role: 'hr' | 'manager' | 'employee' | 'payroll',
      managerId: string | null,
    ) =>
      db.orm.public.Employee.create({
        email,
        passwordHash,
        employeeNo,
        firstName,
        lastName,
        role,
        status: 'active',
        hireDate: '2026-01-05',
        officeId: office.id,
        departmentId: dept.id,
        managerId,
      });

    const hr = await mk('hr@scenario.local', 'HR-001', 'Harriet', 'Reyes', 'hr', null);
    const mgrA = await mk('maya@scenario.local', 'MGR-001', 'Maya', 'Santos', 'manager', hr.id);
    const mgrB = await mk('marco@scenario.local', 'MGR-002', 'Marco', 'Dela Cruz', 'manager', hr.id);
    const payroll = await mk('payroll@scenario.local', 'PAY-001', 'Paula', 'Lim', 'payroll', null);

    hrToken = mintAccessToken(hr.id, 'hr');
    mgrTokens = {
      'EMP-001': mintAccessToken(mgrA.id, 'manager'),
      'EMP-003': mintAccessToken(mgrA.id, 'manager'),
      'EMP-007': mintAccessToken(mgrB.id, 'manager'),
    };
    payrollToken = mintAccessToken(payroll.id, 'payroll');

    const managerByNo: Record<string, typeof mgrA> = {
      'EMP-001': mgrA, 'EMP-002': mgrA, 'EMP-003': mgrA, 'EMP-004': mgrA, 'EMP-005': mgrA,
      'EMP-006': mgrB, 'EMP-007': mgrB, 'EMP-008': mgrB, 'EMP-009': mgrB, 'EMP-010': mgrB,
    };
    employees = [];
    for (const row of EXPECTED_ROWS) {
      const [firstName, ...rest] = row.employeeName.split(' ');
      const person = await mk(
        `${row.employeeNo.toLowerCase()}@scenario.local`,
        row.employeeNo,
        firstName!,
        rest.join(' '),
        'employee',
        managerByNo[row.employeeNo]!.id,
      );
      employees.push({
        id: person.id,
        employeeNo: row.employeeNo,
        token: mintAccessToken(person.id, 'employee'),
        shift: row.employeeNo === 'EMP-009' || row.employeeNo === 'EMP-010' ? 'night' : 'day',
        absentDates: new Set(ABSENT_PLAN[row.employeeNo] ?? []),
        lateInLocal: LATE_PLAN[row.employeeNo] ?? {},
      });
    }
    byEmployeeNo = new Map(employees.map((e) => [e.employeeNo, e]));

    // Shifts, holiday and assignments through the schedules API.
    const dayTemplate = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hrToken))
      .send({
        name: 'Scenario Day (09:00-18:00)',
        startTime: '09:00',
        endTime: '18:00',
        crossesMidnight: false,
        graceMinutes: 10,
        breakMinutes: 60,
        workingDays: [1, 2, 3, 4, 5],
      })
      .expect(201);
    const nightTemplate = await http()
      .post('/api/v1/schedules/shift-templates')
      .set(bearer(hrToken))
      .send({
        name: 'Scenario Night (22:00-06:00)',
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
        graceMinutes: 10,
        breakMinutes: 0,
        workingDays: [1, 2, 3, 4],
      })
      .expect(201);
    for (const employee of employees) {
      await http()
        .post('/api/v1/schedules/assignments')
        .set(bearer(hrToken))
        .send({
          employeeId: employee.id,
          shiftTemplateId: (employee.shift === 'day' ? dayTemplate.body.id : nightTemplate.body.id) as string,
          effectiveFrom: '2026-02-01',
        })
        .expect(201);
    }
    await http()
      .post('/api/v1/schedules/holidays')
      .set(bearer(hrToken))
      .send({ officeId: office.id, date: HOLIDAY, name: 'Scenario Holiday' })
      .expect(201);

    // Leave types via API; accruals seeded as ledger grants.
    const vacation = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hrToken))
      .send({ name: 'Vacation', annualAllowance: 15, isPaid: true })
      .expect(201);
    vacationTypeId = vacation.body.id as string;
    const sick = await http()
      .post('/api/v1/leave/types')
      .set(bearer(hrToken))
      .send({ name: 'Sick Leave', annualAllowance: 10, isPaid: true })
      .expect(201);
    sickTypeId = sick.body.id as string;
    const accrual = async (employeeId: string, leaveTypeId: string, days: number) =>
      db.orm.public.LeaveLedger.create({
        employeeId,
        leaveTypeId,
        deltaDays: days,
        reason: 'accrual',
        grantYear: 2026,
        requestId: null,
        note: 'scenario accrual',
      });
    await accrual(byEmployeeNo.get('EMP-001')!.id, vacationTypeId, 15);
    await accrual(byEmployeeNo.get('EMP-003')!.id, sickTypeId, 10);
    await accrual(byEmployeeNo.get('EMP-007')!.id, vacationTypeId, 15);
  }, 180_000);

  afterAll(async () => {
    await app.close();
  }, 60_000);

  it('leave: employees request, their managers approve, balances deduct', async () => {
    const fileAndApprove = async (
      employeeNo: string,
      leaveTypeId: string,
      startDate: string,
      endDate: string,
      reason: string,
      expectedDays: number,
    ) => {
      const employee = byEmployeeNo.get(employeeNo)!;
      const created = await http()
        .post('/api/v1/leave/requests')
        .set(bearer(employee.token))
        .send({ leaveTypeId, startDate, endDate, reason })
        .expect(201);
      expect(created.body.days).toBe(expectedDays);
      expect(created.body.status).toBe('pending');
      const decided = await http()
        .patch(`/api/v1/leave/requests/${created.body.id as string}/decide`)
        .set(bearer(mgrTokens[employeeNo]!))
        .send({ decision: 'approve' })
        .expect(200);
      expect(decided.body.status).toBe('approved');
    };

    await fileAndApprove('EMP-001', vacationTypeId, '2026-02-09', '2026-02-10', 'Beach trip', 2);
    await fileAndApprove('EMP-003', sickTypeId, '2026-02-18', '2026-02-18', 'Flu', 1);
    await fileAndApprove('EMP-007', vacationTypeId, '2026-02-16', '2026-02-18', 'Family trip', 3);

    const balances = await http()
      .get(`/api/v1/leave/balances/${byEmployeeNo.get('EMP-001')!.id}`)
      .set(bearer(hrToken))
      .expect(200);
    const vacation = (balances.body.balances as Array<{ leaveTypeId: string; balance: number }>).find(
      (b) => b.leaveTypeId === vacationTypeId,
    );
    expect(vacation?.balance).toBe(13);
  }, 120_000);

  it('punches the whole month and runs nightly reconciliation daily', async () => {
    for (const date of februaryDates()) {
      const weekday = weekdayOf(date);
      const isWeekday = weekday >= 1 && weekday <= 5;

      if (isWeekday && date !== HOLIDAY) {
        for (const employee of employees) {
          if (isOnLeave(employee.employeeNo, date) || employee.absentDates.has(date)) continue;
          if (employee.shift === 'day') {
            const inLocal = employee.lateInLocal[date] ?? '09:00';
            await punch(employee, 'clock-in', manilaToUtcIso(date, inLocal));
            const out = await punch(employee, 'clock-out', manilaToUtcIso(date, '18:00'));
            expect(out.day.workDate).toBe(date);
            expect(out.day.status).toBe(employee.lateInLocal[date] ? 'late' : 'present');
          } else if (weekday <= 4) {
            const inLocal = employee.lateInLocal[date] ?? '22:00';
            const inn = await punch(employee, 'clock-in', manilaToUtcIso(date, inLocal));
            expect(inn.day.workDate).toBe(date);
            const out = await punch(employee, 'clock-out', manilaToUtcIso(date, '06:00', 1));
            expect(out.day.workDate).toBe(date);
            expect(out.day.status).toBe(employee.lateInLocal[date] ? 'late' : 'present');
          }
        }
      }

      // Simulate that night's reconciliation run (next local noon): marks
      // absent/on_leave/holiday for `date` and recomputes punched days.
      clock.set(manilaToUtcIso(date, '12:00', 1));
      await reconcileDueDays();
    }

    // Spot-check the materialized statuses behind the export numbers.
    const dayOf = async (employeeNo: string, workDate: string) => {
      const employee = byEmployeeNo.get(employeeNo)!;
      const res = await http()
        .get(`/api/v1/attendance/days/${employee.id}/${workDate}`)
        .set(bearer(hrToken))
        .expect(200);
      return res.body as { status: string; workedMinutes: number };
    };
    expect(await dayOf('EMP-001', '2026-02-09')).toMatchObject({ status: 'on_leave' });
    expect(await dayOf('EMP-002', '2026-02-20')).toMatchObject({ status: 'absent' });
    expect(await dayOf('EMP-004', HOLIDAY)).toMatchObject({ status: 'holiday' });
    expect(await dayOf('EMP-010', '2026-02-24')).toMatchObject({ status: 'late', workedMinutes: 460 });
    expect(await dayOf('EMP-009', '2026-02-26')).toMatchObject({ status: 'present', workedMinutes: 480 });
  }, 600_000);

  it('locks February and exports the hand-computed CSV as payroll', async () => {
    const created = await http()
      .post('/api/v1/periods')
      .set(bearer(hrToken))
      .send({ startDate: '2026-02-01', endDate: '2026-02-28' })
      .expect(201);
    periodId = created.body.id as string;

    const summary = await http()
      .get(`/api/v1/periods/${periodId}/summary`)
      .set(bearer(hrToken))
      .expect(200);
    const rows = summary.body.rows as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.employeeNo)).toEqual(EXPECTED_ROWS.map((r) => r.employeeNo));
    for (const expected of EXPECTED_ROWS) {
      const row = rows.find((r) => r.employeeNo === expected.employeeNo)!;
      expect(row.employeeName, expected.employeeNo).toBe(expected.employeeName);
      expect(row.scheduledDays, expected.employeeNo).toBe(expected.scheduledDays);
      expect(row.present, expected.employeeNo).toBe(expected.present);
      expect(row.late, expected.employeeNo).toBe(expected.late);
      expect(row.absent, expected.employeeNo).toBe(expected.absent);
      expect(row.workedMinutes, expected.employeeNo).toBe(expected.workedMinutes);
      const leaveByType = row.leaveDaysByType as Record<string, number>;
      expect(leaveByType[sickTypeId] ?? 0, expected.employeeNo).toBe(expected.sick);
      expect(leaveByType[vacationTypeId] ?? 0, expected.employeeNo).toBe(expected.vacation);
    }

    const locked = await http()
      .post(`/api/v1/periods/${periodId}/lock`)
      .set(bearer(hrToken))
      .expect(200);
    expect(locked.body.status).toBe('locked');

    const exported = await http()
      .post(`/api/v1/periods/${periodId}/export`)
      .set(bearer(payrollToken))
      .expect(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect(exported.headers['content-disposition']).toContain(
      'oas-2026-02-01_2026-02-28.csv',
    );
    expect(exported.text).toBe(EXPECTED_CSV);

    const period = await http()
      .get(`/api/v1/periods/${periodId}`)
      .set(bearer(payrollToken))
      .expect(200);
    expect(period.body.status).toBe('exported');

    // The locked month now rejects writes.
    clock.set('2026-02-10T01:00:00Z');
    const late = await http()
      .post('/api/v1/attendance/clock-in')
      .set(bearer(byEmployeeNo.get('EMP-002')!.token))
      .send({ idempotencyKey: 'scn-post-lock-clock-in' });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('DAY_LOCKED');
  }, 180_000);
});
