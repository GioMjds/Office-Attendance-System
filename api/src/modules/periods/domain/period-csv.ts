import { stringify } from 'csv-stringify/sync';
import type { PeriodExportRow } from '../periods.types.js';

export interface LeaveTypeColumn {
  id: string;
  name: string;
  header: string;
}

/** Locale-independent comparison so fixtures stay byte-identical across machines. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function leaveTypeSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'type';
}

export function leaveTypeColumns(
  types: ReadonlyArray<{ id: string; name: string }>,
): LeaveTypeColumn[] {
  const sorted = [...types].sort((a, b) => compareText(a.name, b.name));
  const used = new Set<string>();
  return sorted.map((t) => {
    const base = `leave_${leaveTypeSlug(t.name)}`;
    let header = base;
    let n = 2;
    while (used.has(header)) header = `${base}_${n++}`;
    used.add(header);
    return { ...t, header };
  });
}

export function renderPeriodCsv(
  rows: ReadonlyArray<PeriodExportRow>,
  types: ReadonlyArray<{ id: string; name: string }>,
): string {
  const columns = leaveTypeColumns(types);
  const records = [...rows]
    .sort(
      (a, b) =>
        compareText(a.employeeNo, b.employeeNo) ||
        compareText(a.employeeId, b.employeeId),
    )
    .map((r) => {
      const record: Record<string, string | number> = {
        employee_no: r.employeeNo,
        employee_name: r.employeeName,
        scheduled_days: r.scheduledDays,
        present: r.present,
        late: r.late,
        absent: r.absent,
      };
      for (const c of columns) record[c.header] = r.leaveDaysByType[c.id] ?? 0;
      record['worked_hours'] = (r.workedMinutes / 60).toFixed(2);
      return record;
    });

  return stringify(records, {
    header: true,
    columns: [
      'employee_no',
      'employee_name',
      'scheduled_days',
      'present',
      'late',
      'absent',
      ...columns.map((c) => c.header),
      'worked_hours',
    ],
    record_delimiter: '\n',
  });
}
