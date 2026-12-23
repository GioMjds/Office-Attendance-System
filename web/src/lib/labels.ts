import type {
  AttendanceStatus,
  CorrectionStatus,
  EmployeeStatus,
  LeaveStatus,
  PeriodStatus,
  PunchSource,
  PunchType,
  Role,
} from '@/api/types';

/**
 * Display labels for API enum values. The API contract keeps snake_case
 * values (`super_admin`, `on_leave`); users see the human label instead.
 */

export const ROLE_LABELS: Record<Role, string> = {
  employee: 'Employee',
  manager: 'Manager',
  hr: 'HR',
  payroll: 'Payroll',
  super_admin: 'Super Admin',
};

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role];
}

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
};

export function employeeStatusLabel(status: EmployeeStatus): string {
  return EMPLOYEE_STATUS_LABELS[status];
}

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  on_leave: 'On Leave',
  holiday: 'Holiday',
  incomplete: 'Incomplete',
};

export function attendanceStatusLabel(status: AttendanceStatus): string {
  return ATTENDANCE_STATUS_LABELS[status];
}

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function leaveStatusLabel(status: LeaveStatus): string {
  return LEAVE_STATUS_LABELS[status];
}

export const CORRECTION_STATUS_LABELS: Record<CorrectionStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function correctionStatusLabel(status: CorrectionStatus): string {
  return CORRECTION_STATUS_LABELS[status];
}

export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = {
  open: 'Open',
  locked: 'Locked',
  exported: 'Exported',
};

export function periodStatusLabel(status: PeriodStatus): string {
  return PERIOD_STATUS_LABELS[status];
}

export const PUNCH_TYPE_LABELS: Record<PunchType, string> = {
  in: 'In',
  out: 'Out',
};

export function punchTypeLabel(type: PunchType): string {
  return PUNCH_TYPE_LABELS[type];
}

export const PUNCH_SOURCE_LABELS: Record<PunchSource, string> = {
  web: 'Web',
  adjustment: 'Adjustment',
  correction: 'Correction',
};

export function punchSourceLabel(source: PunchSource): string {
  return PUNCH_SOURCE_LABELS[source];
}

/** `leave_request` -> `Leave request` */
export function humanize(value: string): string {
  const words = value.replace(/[_.-]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : value;
}

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  employee: 'Employee',
  leave_request: 'Leave Request',
  leave_type: 'Leave Type',
  pay_period: 'Pay Period',
  punch: 'Punch',
};

export function auditEntityLabel(entity: string): string {
  return AUDIT_ENTITY_LABELS[entity] ?? humanize(entity);
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'employee.created': 'Employee Created',
  'employee.manager_changed': 'Employee Manager Changed',
  'employee.role_changed': 'Employee Role Changed',
  'employee.status_changed': 'Employee Status Changed',
  'leave.approved': 'Leave Approved',
  'leave.cancelled': 'Leave Cancelled',
  'leave.rejected': 'Leave Rejected',
  'leave_type.created': 'Leave Type Created',
  'leave_type.updated': 'Leave Type Updated',
  'period.created': 'Period Created',
  'period.exported': 'Period Exported',
  'period.locked': 'Period Locked',
  'period.unlocked': 'Period Unlocked',
  'punch.adjusted': 'Punch Adjusted',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? humanize(action);
}
