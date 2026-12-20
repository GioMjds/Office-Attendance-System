import argon2 from 'argon2';
import { db } from '../../prisma/db.js';

/**
 * Dev seed: the demo company — one office (+ timezone), two departments,
 * an HR admin, a super admin, a payroll user, two managers, ten employees
 * (EMP-001…EMP-010) on a day shift and an overnight shift, leave types
 * with current-year grants. Idempotent — re-running only fills gaps,
 * never duplicates or resets rows that already exist. Run with
 * `bun run seed`. All demo accounts share SEED_ADMIN_PASSWORD.
 *
 * Overrides (env): SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (dev only — change
 * before any shared use), SEED_OFFICE_TIMEZONE.
 */
const ADMIN_EMAIL = (
  process.env['SEED_ADMIN_EMAIL'] ?? 'hr@oas.local'
).toLowerCase();
const ADMIN_PASSWORD = process.env['SEED_ADMIN_PASSWORD'] ?? 'ChangeMe123!';
const SUPER_ADMIN_EMAIL = (
  process.env['SEED_SUPER_ADMIN_EMAIL'] ?? 'admin@oas.local'
).toLowerCase();
const SUPER_ADMIN_PASSWORD =
  process.env['SEED_SUPER_ADMIN_PASSWORD'] ?? ADMIN_PASSWORD;
const OFFICE_NAME = 'Head Office';
const OFFICE_TIMEZONE = process.env['SEED_OFFICE_TIMEZONE'] ?? 'Asia/Manila';
const DEMO_EMAIL = 'employee@oas.local';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

interface DemoEmployeeDef {
  email: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  role: 'manager' | 'employee' | 'payroll';
  managerId: string | null;
  departmentId: string | null;
  nightShift?: boolean;
}

/** Find-or-create one demo account; returns its id (existing rows untouched). */
async function ensureEmployee(
  def: DemoEmployeeDef,
  passwordHash: string,
  officeId: string,
): Promise<string> {
  const existing = await db.orm.public.Employee.where((e) =>
    e.email.eq(def.email),
  ).first();
  if (existing) return existing.id;
  const created = await db.orm.public.Employee.create({
    email: def.email,
    passwordHash,
    employeeNo: def.employeeNo,
    firstName: def.firstName,
    lastName: def.lastName,
    role: def.role,
    status: 'active',
    hireDate: '2026-01-05',
    officeId,
    departmentId: def.departmentId,
    managerId: def.managerId,
  });
  console.log(`Seeded ${def.role} ${def.email} (${def.employeeNo}).`);
  return created.id;
}

async function ensureAssignment(
  employeeId: string,
  shiftTemplateId: string,
): Promise<void> {
  const existing = await db.orm.public.ScheduleAssignment.where({
    employeeId,
  }).first();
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

  // Super admin (god role). Only a super admin can grant/revoke this role via
  // the API; the seed is the bootstrap path.
  const existingSuperAdmin = await db.orm.public.Employee.where((e) =>
    e.email.eq(SUPER_ADMIN_EMAIL),
  ).first();
  let superAdminId: string;
  if (!existingSuperAdmin) {
    const superAdmin = await db.orm.public.Employee.create({
      email: SUPER_ADMIN_EMAIL,
      passwordHash: await argon2.hash(SUPER_ADMIN_PASSWORD, ARGON_OPTIONS),
      employeeNo: 'ADM-001',
      firstName: 'System',
      lastName: 'Admin',
      role: 'super_admin',
      status: 'active',
      hireDate: '2026-01-05',
      officeId: office.id,
      departmentId: departmentIds.get('Administration') ?? null,
      managerId: null,
    });
    superAdminId = superAdmin.id;
    console.log(`Seeded super admin ${SUPER_ADMIN_EMAIL}.`);
  } else {
    superAdminId = existingSuperAdmin.id;
    console.log(
      `Super admin ${SUPER_ADMIN_EMAIL} already exists — nothing changed.`,
    );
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

  // Overnight shift (22:00–06:00 Manila wall-clock, Mon–Fri, 10m grace).
  const nightTemplateName = 'Night (22:00-06:00)';
  const nightTemplate =
    (await db.orm.public.ShiftTemplate.where({ name: nightTemplateName }).first()) ??
    (await db.orm.public.ShiftTemplate.create({
      name: nightTemplateName,
      startTime: '22:00',
      endTime: '06:00',
      crossesMidnight: true,
      graceMinutes: 10,
      breakMinutes: 0,
      workingDays: [1, 2, 3, 4, 5],
      active: true,
    }));

  // Demo company: payroll, two managers, and employees EMP-002…EMP-010
  // (EMP-001 is the original demo employee below). All share the demo
  // password; one argon2 hash is reused for every created account.
  const operationsId = departmentIds.get('Operations') ?? null;
  const adminDeptId = departmentIds.get('Administration') ?? null;
  const demoPasswordHash = await argon2.hash(ADMIN_PASSWORD, ARGON_OPTIONS);

  await ensureEmployee(
    {
      email: 'payroll@oas.local',
      employeeNo: 'PAY-001',
      firstName: 'Paula',
      lastName: 'Lim',
      role: 'payroll',
      managerId: null,
      departmentId: adminDeptId,
    },
    demoPasswordHash,
    office.id,
  );
  const managerAId = await ensureEmployee(
    {
      email: 'maya@oas.local',
      employeeNo: 'MGR-001',
      firstName: 'Maya',
      lastName: 'Santos',
      role: 'manager',
      managerId: adminId,
      departmentId: operationsId,
    },
    demoPasswordHash,
    office.id,
  );
  const managerBId = await ensureEmployee(
    {
      email: 'marco@oas.local',
      employeeNo: 'MGR-002',
      firstName: 'Marco',
      lastName: 'Dela Cruz',
      role: 'manager',
      managerId: adminId,
      departmentId: operationsId,
    },
    demoPasswordHash,
    office.id,
  );

  const demoEmployeeDefs: DemoEmployeeDef[] = [
    { email: 'emp002@oas.local', employeeNo: 'EMP-002', firstName: 'Ben', lastName: 'Aquino', role: 'employee', managerId: managerAId, departmentId: operationsId },
    { email: 'emp003@oas.local', employeeNo: 'EMP-003', firstName: 'Cora', lastName: 'Diaz', role: 'employee', managerId: managerAId, departmentId: operationsId },
    { email: 'emp004@oas.local', employeeNo: 'EMP-004', firstName: 'Dan', lastName: 'Flores', role: 'employee', managerId: managerAId, departmentId: operationsId },
    { email: 'emp005@oas.local', employeeNo: 'EMP-005', firstName: 'Eva', lastName: 'Garcia', role: 'employee', managerId: managerAId, departmentId: operationsId },
    { email: 'emp006@oas.local', employeeNo: 'EMP-006', firstName: 'Finn', lastName: 'Hernandez', role: 'employee', managerId: managerBId, departmentId: operationsId },
    { email: 'emp007@oas.local', employeeNo: 'EMP-007', firstName: 'Gia', lastName: 'Mendoza', role: 'employee', managerId: managerBId, departmentId: operationsId },
    { email: 'emp008@oas.local', employeeNo: 'EMP-008', firstName: 'Hugo', lastName: 'Navarro', role: 'employee', managerId: managerBId, departmentId: operationsId },
    { email: 'emp009@oas.local', employeeNo: 'EMP-009', firstName: 'Ivy', lastName: 'Ocampo', role: 'employee', managerId: managerBId, departmentId: operationsId, nightShift: true },
    { email: 'emp010@oas.local', employeeNo: 'EMP-010', firstName: 'Jay', lastName: 'Pascual', role: 'employee', managerId: managerBId, departmentId: operationsId, nightShift: true },
  ];
  const demoEmployeeIds: string[] = [];
  for (const def of demoEmployeeDefs) {
    demoEmployeeIds.push(await ensureEmployee(def, demoPasswordHash, office.id));
  }

  // Demo employee (EMP-001) reporting to manager A.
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
      managerId: managerAId,
    });
    demoId = demo.id;
    console.log(`Seeded demo employee ${DEMO_EMAIL}.`);
  } else {
    demoId = existingDemo.id;
    console.log(
      `Demo employee ${DEMO_EMAIL} already exists — nothing changed.`,
    );
  }

  const leaveTypeDefs = [
    { name: 'Vacation', annualAllowance: 15, isPaid: true },
    { name: 'Sick Leave', annualAllowance: 10, isPaid: true },
  ];
  const grantYear = 2026;
  const grantEmployeeIds = [
    adminId,
    managerAId,
    managerBId,
    demoId,
    ...demoEmployeeIds,
  ];
  for (const def of leaveTypeDefs) {
    const leaveType =
      (await db.orm.public.LeaveType.where({ name: def.name }).first()) ??
      (await db.orm.public.LeaveType.create({ ...def, active: true }));
    for (const employeeId of grantEmployeeIds) {
      const existing = await db.orm.public.LeaveLedger.where({
        employeeId,
        leaveTypeId: leaveType.id,
        reason: 'accrual',
        grantYear,
      }).first();
      if (!existing) {
        await db.orm.public.LeaveLedger.create({
          employeeId,
          leaveTypeId: leaveType.id,
          deltaDays: def.annualAllowance,
          reason: 'accrual',
          grantYear,
          requestId: null,
          note: 'Seed allowance',
        });
      }
    }
    console.log(
      `Seed leave type "${def.name}" ensured (allowance ${def.annualAllowance}).`,
    );
  }

  await ensureAssignment(adminId, template.id);
  await ensureAssignment(superAdminId, template.id);
  await ensureAssignment(managerAId, template.id);
  await ensureAssignment(managerBId, template.id);
  await ensureAssignment(demoId, template.id);
  for (const [index, employeeId] of demoEmployeeIds.entries()) {
    const def = demoEmployeeDefs[index];
    await ensureAssignment(
      employeeId,
      def?.nightShift ? nightTemplate.id : template.id,
    );
  }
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
