/**
 * API contract types, mirrored by hand from
 * api/src/common/types/permissions.ts and the modules' Zod response schemas.
 * OpenAPI codegen replaces these once the API ships @Api* annotations.
 */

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

/** GET /auth/me and the `employee` field of the token response. */
export interface AuthEmployee {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
}

/** POST /auth/login and /auth/refresh body (refresh token is an httpOnly cookie). */
export interface TokenPairResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  employee: AuthEmployee;
}

/** Standard list envelope: GET /employees, /attendance/days, … */
export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Error envelope from AllExceptionsFilter. */
export interface ApiErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}
