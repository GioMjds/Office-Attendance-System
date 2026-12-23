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
  'correction:request',
  'correction:read',
  'correction:approve',
  'correction:cancel',
  'notification:read',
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

// ---------------------------------------------------------------------------
// Attendance (api/src/modules/attendance/attendance.schema.ts)
// ---------------------------------------------------------------------------

export const PUNCH_TYPES = ['in', 'out'] as const;
export type PunchType = (typeof PUNCH_TYPES)[number];
export type PunchSource = 'web' | 'adjustment' | 'correction';

export interface AttendancePunch {
  id: string;
  employeeId: string;
  type: PunchType;
  occurredAt: string;
  workDate: string;
  source: PunchSource;
  idempotencyKey: string;
  reason: string | null;
  adjustedById: string | null;
  createdAt: string;
}

export interface ShiftSnapshot {
  shiftTemplateId: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  timezone: string;
}

export const ATTENDANCE_STATUSES = [
  'present',
  'late',
  'absent',
  'on_leave',
  'holiday',
  'incomplete',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceDay {
  id: string;
  employeeId: string;
  workDate: string;
  shift: ShiftSnapshot;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  status: AttendanceStatus;
  locked: boolean;
  createdAt: string;
  updatedAt: string;
}

/** GET /attendance/current: the actor's open session and its day, if any. */
export interface CurrentAttendance {
  openPunch: AttendancePunch | null;
  day: AttendanceDay | null;
}

/** POST /attendance/clock-in, /clock-out and /adjustments response. */
export interface ClockResponse {
  punch: AttendancePunch;
  day: AttendanceDay;
}

// ---------------------------------------------------------------------------
// Leave (api/src/modules/leave/leave.schema.ts)
// ---------------------------------------------------------------------------

export const LEAVE_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const LEDGER_REASONS = [
  'accrual',
  'request',
  'reversal',
  'adjustment',
] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export interface LeaveType {
  id: string;
  name: string;
  annualAllowance: number;
  isPaid: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  approverId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerEntry {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  deltaDays: number;
  reason: LedgerReason;
  requestId: string | null;
  grantYear: number | null;
  note: string | null;
  createdAt: string;
}

export interface LeaveBalanceEntry {
  leaveTypeId: string;
  leaveTypeName: string;
  annualAllowance: number;
  balance: number;
  totalGranted: number;
  totalUsed: number;
  totalReversed: number;
  entries: LedgerEntry[];
}

/** GET /leave/balances/:employeeId */
export interface LeaveBalanceResponse {
  employeeId: string;
  balances: LeaveBalanceEntry[];
}

// ---------------------------------------------------------------------------
// Corrections (api/src/modules/corrections/corrections.schema.ts)
// ---------------------------------------------------------------------------

export const CORRECTION_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export interface CorrectionRequest {
  id: string;
  employeeId: string;
  workDate: string;
  proposedIn: string | null;
  proposedOut: string | null;
  reason: string;
  status: CorrectionStatus;
  approverId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Notifications (api/src/modules/notifications/notifications.schema.ts)
// ---------------------------------------------------------------------------

export const NOTIFICATION_TYPES = [
  'leave.requested',
  'leave.approved',
  'leave.rejected',
  'leave.cancelled',
  'correction.requested',
  'correction.approved',
  'correction.rejected',
  'correction.cancelled',
  'attendance.incomplete',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Named AppNotification to avoid shadowing the DOM Notification type. */
export interface AppNotification {
  id: string;
  recipientId: string;
  type: NotificationType;
  payload: Record<string, unknown>;
  readAt: string | null;
  deliveryKey: string;
  createdAt: string;
  updatedAt: string;
}

/** GET /notifications/unread-count */
export interface UnreadCountResponse {
  unreadCount: number;
}

/** POST /notifications/read-all */
export interface ReadAllResponse {
  updated: number;
}

// ---------------------------------------------------------------------------
// Employees (api/src/modules/employees/employees.schema.ts)
// ---------------------------------------------------------------------------

export type EmployeeStatus = 'active' | 'inactive';

export interface Employee {
  id: string;
  email: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: EmployeeStatus;
  hireDate: string;
  officeId: string;
  departmentId: string | null;
  managerId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Offices, departments and schedules
// (api/src/modules/employees and api/src/modules/{offices,departments,schedules})
// ---------------------------------------------------------------------------

export interface Office {
  id: string;
  name: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface Department {
  id: string;
  name: string;
  officeId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftTemplate {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  workingDays: number[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftAssignment {
  id: string;
  employeeId: string;
  shiftTemplateId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

export interface Holiday {
  id: string;
  officeId: string;
  date: string;
  name: string;
  createdAt: string;
}

/** POST /leave/grants/yearly */
export interface YearlyGrantResult {
  year: number;
  granted: number;
  skipped: number;
}

// ---------------------------------------------------------------------------
// Periods (api/src/modules/periods/periods.schema.ts + periods.types.ts)
// ---------------------------------------------------------------------------

export const PERIOD_STATUSES = ['open', 'locked', 'exported'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

export interface PayPeriod {
  id: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  lockedAt: string | null;
  lockedById: string | null;
  exportedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** POST /periods/:id/lock answers with just the flipped identity + status. */
export interface LockPeriodResponse {
  id: string;
  startDate: string;
  endDate: string;
  status: 'locked';
}

export interface PeriodExportRow {
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  scheduledDays: number;
  present: number;
  late: number;
  absent: number;
  /** leaveTypeId -> approved leave days inside the period. */
  leaveDaysByType: Record<string, number>;
  workedMinutes: number;
}

/** GET /periods/:id/summary */
export interface PeriodSummary {
  rows: PeriodExportRow[];
  leaveTypes: { id: string; name: string }[];
}

/** One entry of the `details.blockers` list on a 409 PERIOD_HAS_BLOCKERS. */
export type PeriodBlocker =
  | { type: 'incomplete_day'; employeeId: string; workDate: string }
  | { type: 'open_session'; employeeId: string; workDate: string }
  | {
      type: 'pending_leave';
      requestId: string;
      employeeId: string;
      startDate: string;
      endDate: string;
    };

// ---------------------------------------------------------------------------
// Audit (api/src/modules/audit/audit.schema.ts)
// ---------------------------------------------------------------------------

export type AuditSnapshot = Record<string, string | number | boolean | null>;

export interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  before: AuditSnapshot | null;
  after: AuditSnapshot | null;
  at: string;
}
