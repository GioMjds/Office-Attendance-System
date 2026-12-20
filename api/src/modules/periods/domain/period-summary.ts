import type { PeriodExportRow } from '../periods.types.js';

type PeriodSummaryTypes = {
  id: string;
  name: string;
};

export interface SummaryEmployee {
  id: string;
  employeeNo: string;
  employeeName: string;
}

export interface SummaryDay {
  employeeId: string;
  status: 'present' | 'late' | 'absent' | 'on_leave' | 'holiday' | 'incomplete';
  workedMinutes: number;
}

export interface SummaryLeaveDay {
  employeeId: string;
  leaveTypeId: string;
  days: number;
}

export interface PeriodSummaryInput {
  /** Every employee with a schedule, attendance or approved leave in the period. */
  employees: ReadonlyArray<SummaryEmployee>;
  /** employeeId → scheduled working days inside the period (holidays excluded). */
  scheduledDays: ReadonlyMap<string, number>;
  days: ReadonlyArray<SummaryDay>;
  approvedLeave: ReadonlyArray<SummaryLeaveDay>;
  /** Union of active leave types and types with days in the period. */
  leaveTypes: ReadonlyArray<PeriodSummaryTypes>;
}

export interface PeriodSummary {
  rows: PeriodExportRow[];
  leaveTypes: ReadonlyArray<PeriodSummaryTypes>;
}

export function buildPeriodSummary(input: PeriodSummaryInput): PeriodSummary {
  const counts = {
    present: new Map<string, number>(),
    late: new Map<string, number>(),
    absent: new Map<string, number>(),
    worked: new Map<string, number>(),
  };
  const leaveByEmployee = new Map<string, Map<string, number>>();

  const bump = (map: Map<string, number>, key: string, by = 1) =>
    map.set(key, (map.get(key) ?? 0) + by);

  for (const day of input.days) {
    if (day.status === 'present') bump(counts.present, day.employeeId);
    else if (day.status === 'late') bump(counts.late, day.employeeId);
    else if (day.status === 'absent') bump(counts.absent, day.employeeId);
    bump(counts.worked, day.employeeId, day.workedMinutes);
  }

  for (const entry of input.approvedLeave) {
    const byType =
      leaveByEmployee.get(entry.employeeId) ?? new Map<string, number>();
    byType.set(
      entry.leaveTypeId,
      (byType.get(entry.leaveTypeId) ?? 0) + entry.days,
    );
    leaveByEmployee.set(entry.employeeId, byType);
  }

  const rows = input.employees.map((e) => ({
    employeeId: e.id,
    employeeNo: e.employeeNo,
    employeeName: e.employeeName,
    scheduledDays: input.scheduledDays.get(e.id) ?? 0,
    present: counts.present.get(e.id) ?? 0,
    late: counts.late.get(e.id) ?? 0,
    absent: counts.absent.get(e.id) ?? 0,
    leaveDaysByType: Object.fromEntries(leaveByEmployee.get(e.id) ?? []),
    workedMinutes: counts.worked.get(e.id) ?? 0,
  }));

  return { rows, leaveTypes: input.leaveTypes };
}
