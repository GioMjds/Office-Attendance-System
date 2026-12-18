import argon2 from 'argon2';
import { db } from '../../prisma/db.js';

/**
 * Dev seed: one office (+ timezone), two departments, one HR admin.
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

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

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
  if (!existingAdmin) {
    await db.orm.public.Employee.create({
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
    console.log(
      `Seeded HR admin ${ADMIN_EMAIL} (office "${OFFICE_NAME}", tz ${OFFICE_TIMEZONE}).`,
    );
  } else {
    console.log(`HR admin ${ADMIN_EMAIL} already exists — nothing changed.`);
  }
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
