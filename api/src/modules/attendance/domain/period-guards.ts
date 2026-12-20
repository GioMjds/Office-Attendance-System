import { conflict } from '../../../common/errors/domain.exception.js';
import type { DbTransaction } from '../../audit/audit.service.js';

export function isDateInLockedPeriod(
  workDate: string,
  periods: ReadonlyArray<{
    startDate: string;
    endDate: string;
    status: string;
  }>,
): boolean {
  return periods.some(
    (p) =>
      (p.status === 'locked' || p.status === 'exported') &&
      p.startDate <= workDate &&
      workDate <= p.endDate,
  );
}

/** Single source of truth for "may this day be written?" */
export async function assertWorkDateUnlocked(
  tx: DbTransaction,
  employeeId: string,
  workDate: string,
): Promise<void> {
  const day = await tx.orm.public.AttendanceDay.where({
    employeeId,
    workDate,
  }).first();
  if (day?.locked) {
    throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
  }
  const periods = await tx.orm.public.PayPeriod.all();
  if (isDateInLockedPeriod(workDate, periods)) {
    throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
  }
}
