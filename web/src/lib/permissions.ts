import type { Permission, Role } from '@/api/types';

/**
 * Mirrored from api/src/common/types/permissions.ts. UX gating only: the
 * API's PermissionsGuard/ScopeService stays authoritative, so hiding a
 * control here is convenience, never security.
 */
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
] as const satisfies readonly Permission[];

const MANAGER_PERMISSIONS = [
  ...EMPLOYEE_PERMISSIONS,
  'leave:approve',
  'correction:approve',
] as const satisfies readonly Permission[];

const HR_PERMISSIONS = [
  'attendance:punch',
  'attendance:read',
  'attendance:adjust',
  'leave:request',
  'leave:read',
  'leave:approve',
  'leave:cancel',
  'correction:request',
  'correction:read',
  'correction:approve',
  'correction:cancel',
  'employees:read',
  'employees:manage',
  'schedules:manage',
  'leave-policy:manage',
  'period:lock',
  'period:unlock',
  'period:export',
  'audit:read',
  'notification:read',
] as const satisfies readonly Permission[];

const PAYROLL_PERMISSIONS = [
  'attendance:read',
  'employees:read',
  'period:export',
  'notification:read',
] as const satisfies readonly Permission[];

export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> =
  {
    employee: new Set(EMPLOYEE_PERMISSIONS),
    manager: new Set(MANAGER_PERMISSIONS),
    hr: new Set(HR_PERMISSIONS),
    super_admin: new Set(HR_PERMISSIONS),
    payroll: new Set(PAYROLL_PERMISSIONS),
  };

export function hasPermission(
  role: Role | undefined,
  permission: Permission,
): boolean {
  return role ? ROLE_PERMISSIONS[role].has(permission) : false;
}

export function hasAnyPermission(
  role: Role | undefined,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => hasPermission(role, permission));
}
