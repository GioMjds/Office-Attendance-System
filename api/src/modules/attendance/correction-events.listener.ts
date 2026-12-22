import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AttendanceService } from './attendance.service.js';
import {
  isoWeekdayOf,
  SchedulesService,
} from '../schedules/schedules.service.js';
import { OnEvent } from '@nestjs/event-emitter';
import type { CorrectionApprovedPayload } from '../corrections/corrections.events.js';
import { isDateInLockedPeriod } from './domain/period-guards.js';

@Injectable()
export class CorrectionEventsListener {
  private readonly logger = new Logger(CorrectionEventsListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly schedules: SchedulesService,
  ) {}

  @OnEvent('correction.approved')
  async onCorrectionApproved(payload: CorrectionApprovedPayload) {
    try {
      const employee = await this.prisma.db.orm.public.Employee.where({
        id: payload.employeeId,
      }).first();
      if (!employee) return;

      const schedule = await this.schedules.resolveSchedule(
        employee.id,
        payload.workDate,
      );
      if (
        !schedule ||
        !schedule.workingDays.includes(isoWeekdayOf(payload.workDate))
      )
        return;

      await this.prisma.db.transaction(async (tx) => {
        const lockedEmployee = await tx.orm.public.Employee.where({
          id: employee.id,
        })
          .forUpdate()
          .first();
        if (!lockedEmployee) return;

        const day = await tx.orm.public.AttendanceDay.where({
          employeeId: employee.id,
          workDate: payload.workDate,
        }).first();
        if (day?.locked) return;

        const periods = await tx.orm.public.PayPeriod.all();
        if (isDateInLockedPeriod(payload.workDate, periods)) return;

        await this.attendance.recomputeDay(
          tx,
          employee.id,
          payload.workDate,
          schedule,
        );
      });

      this.logger.log(
        `Recomputed correction day ${payload.workDate} for employee ${payload.employeeId}.`,
      );
    } catch (error) {
      this.logger.error(
        `Correction recompute failed for employee ${payload.employeeId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
