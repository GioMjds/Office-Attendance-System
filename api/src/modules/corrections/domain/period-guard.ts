import { conflict } from '../../../common/errors/domain.exception.js';
import type { DbTransaction } from '../../audit/audit.service.js';

export async function assertCorrectionDateUnlocked(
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
  const hit = periods.some(
    (p) =>
      (p.status === 'locked' || p.status === 'exported') &&
      p.startDate <= workDate &&
      workDate <= p.endDate,
  );

  if (hit) {
    throw conflict('DAY_LOCKED', 'Attendance for this date is locked.');
  }
}
