export type PeriodStatus = 'open' | 'locked' | 'exported';

export interface PeriodRow {
  id: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  lockedAt: Date | null;
  lockedById: string | null;
  exportedAt: Date | null;
}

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

export interface PeriodExportRow {
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  scheduledDays: number;
  present: number;
  late: number;
  absent: number;
  leaveDaysByType: Record<string, number>;
  workedMinutes: number;
}

export interface AuditFilter {
  actorId?: string;
  entity?: string;
  action?: string;
  from?: string;
  to?: string;
}

export type PeriodRecord = {
  id: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  lockedAt: Date | null;
  lockedById: string | null;
  exportedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};