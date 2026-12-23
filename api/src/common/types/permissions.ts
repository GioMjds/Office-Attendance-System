export const ROLES = [
  'employee',
  'manager',
  'hr',
  'payroll',
  'super_admin',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'attendance:punch',
  'attendance:read',
  'attendance:adjust',
  'leave:request',
  'leave:read',
  'leave:approve',
  'leave:cancel',
  'employees:read',
  'employees:manage',
  'schedules:manage',
  'leave-policy:manage',
  'period:lock',
  'period:unlock',
  'period:export',
  'audit:read',
  'correction:request',
  'correction:read',
  'correction:approve',
  'correction:cancel',
  'notification:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export interface AuthenticatedActor {
  employeeId: string;
  role: Role;
}

const EMPLOYEE_PERMISSIONS = [
  'attendance:punch',
  'attendance:read',
  'leave:request',
  'leave:read',
  'leave:cancel',
  'correction:request',
  'correction:read',
  'correction:cancel',
  'employees:read',
  'notification:read',
] satisfies readonly Permission[];

const MANAGER_PERMISSIONS = [
  ...EMPLOYEE_PERMISSIONS,
  'leave:approve',
  'correction:approve',
] satisfies readonly Permission[];

export const ROLE_PERMISSIONS = {
  employee: new Set(EMPLOYEE_PERMISSIONS),
  manager: new Set(MANAGER_PERMISSIONS),
  hr: new Set(PERMISSIONS),
  super_admin: new Set(PERMISSIONS),
  payroll: new Set<Permission>([
    'attendance:read',
    'employees:read',
    'period:export',
    'notification:read',
  ]),
} as Readonly<Record<Role, ReadonlySet<Permission>>>;

export function hasAllPermissions(
  role: Role,
  required: readonly Permission[],
): boolean {
  const granted = ROLE_PERMISSIONS[role];
  if (!granted) return false;
  return required.every((permission) => granted.has(permission));
}
