export interface ShiftSnapshotRow {
  shiftTemplateId: string;
  name: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  graceMinutes: number;
  breakMinutes: number;
  timezone: string;
}

export interface PunchRow {
  id: string;
  employeeId: string;
  type: string;
  occurredAt: Date;
  workDate: string;
  source: string;
  idempotencyKey: string;
  reason: string | null;
  adjustedById: string | null;
  createdAt: Date;
}

export interface AttendanceDayRow {
  id: string;
  employeeId: string;
  workDate: string;
  shift: ShiftSnapshotRow;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  status: string;
  locked: boolean;
  createdAt: Date;
  updatedAt: Date;
}
