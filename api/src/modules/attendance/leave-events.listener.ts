import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DateTime } from 'luxon';
import { PrismaService } from '../../database/prisma.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import { enumerateDateRange } from '../../common/utils/date-only.js';
import {
  isoWeekdayOf,
  SchedulesService,
} from '../schedules/schedules.service.js';
import type {
  LeaveApprovedPayload,
  LeaveCancelledPayload,
} from '../leave/leave.events.js';
import { AttendanceService } from './attendance.service.js';
import { isDateInLockedPeriod, assertWorkDateUnlocked } from './domain/period-guards.js';

@Injectable()
export class LeaveEventsListener {
  private readonly logger = new Logger(LeaveEventsListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly schedules: SchedulesService,
    private readonly clock: ClockService,
  ) {}

  @OnEvent('leave.approved')
  async onLeaveApproved(payload: LeaveApprovedPayload): Promise<void> {
    await this.recomputeRange(payload);
  }

  @OnEvent('leave.cancelled')
  async onLeaveCancelled(payload: LeaveCancelledPayload): Promise<void> {
    await this.recomputeRange(payload);
  }

  private async recomputeRange(payload: LeaveApprovedPayload): Promise<void> {
    try {
      const employee = await this.prisma.db.orm.public.Employee.where({
        id: payload.employeeId,
      }).first();
      if (!employee) return;
      const office = await this.prisma.db.orm.public.Office.where({
        id: employee.officeId,
      }).first();
      if (!office) return;
      const localToday = DateTime.fromJSDate(this.clock.now(), {
        zone: office.timezone,
      }).toISODate();
      if (!localToday) return;

      for (const workDate of enumerateDateRange(
        payload.startDate,
        payload.endDate,
      )) {
        if (workDate > localToday) continue;
        const schedule = await this.schedules.resolveSchedule(
          employee.id,
          workDate,
        );
        if (!schedule || !schedule.workingDays.includes(isoWeekdayOf(workDate)))
          continue;
        await this.prisma.db.transaction(async (tx) => {
          const lockedEmployee = await tx.orm.public.Employee.where({
            id: employee.id,
          })
            .forUpdate()
            .first();
          if (!lockedEmployee) return;
          const day = await tx.orm.public.AttendanceDay.where({
            employeeId: employee.id,
            workDate,
          }).first();
          if (day?.locked) return;
          const periods = await tx.orm.public.PayPeriod.all();
          if (isDateInLockedPeriod(workDate, periods)) return;
          await this.attendance.recomputeDay(
            tx,
            employee.id,
            workDate,
            schedule,
          );
        });
      }
      this.logger.log(
        `Recomputed leave range ${payload.startDate}..${payload.endDate} for employee ${payload.employeeId}.`,
      );
    } catch (err) {
      this.logger.error(
        `Leave recompute failed for employee ${payload.employeeId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
