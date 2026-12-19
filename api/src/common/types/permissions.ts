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
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** What the JWT strategy puts on `request.user`. Team membership is never stored here. */
export interface AuthenticatedActor {
  employeeId: string;
  role: Role;
}

const EMPLOYEE_PERMISSIONS = [
  'attendance:punch',
  'attendance:read', // scope: self
  'leave:request',
  'leave:read', // scope: self
  'leave:cancel', // scope: own requests
  'employees:read', // scope: self
] satisfies readonly Permission[];

const MANAGER_PERMISSIONS: readonly Permission[] = [
  ...EMPLOYEE_PERMISSIONS,
  'leave:approve',
];

// Permission says WHAT you may do. ScopeService decides TO WHOM (self / team / all).
export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> =
  {
    employee: new Set(EMPLOYEE_PERMISSIONS),
    manager: new Set(MANAGER_PERMISSIONS),
    hr: new Set(PERMISSIONS), // HR holds every permission
    super_admin: new Set(PERMISSIONS), // god role today; the dynamic-RBAC module differentiates it from HR
    payroll: new Set<Permission>([
      'attendance:read', // scope: locked periods only
      'employees:read', // scope: basic fields only
      'period:export',
    ]),
  };

/** True only if the role holds every required permission (AND semantics). */
export function hasAllPermissions(
  role: Role,
  required: readonly Permission[],
): boolean {
  const granted = ROLE_PERMISSIONS[role];
  if (!granted) return false;
  return required.every((permission) => granted.has(permission));
}
