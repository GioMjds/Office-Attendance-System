import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../database/prisma.service.js';
import { enumerateDateRange } from '../../common/utils/date-only.js';
import type {
  PeriodLockedPayload,
  PeriodUnlockedPayload,
} from '../periods/periods.events.js';

@Injectable()
export class PeriodEventsListener {
  constructor(private readonly prisma: PrismaService) {}

  @OnEvent('period.locked')
  async onPeriodLocked(payload: PeriodLockedPayload): Promise<void> {
    await this.setDaysLocked(payload.periodId, true);
  }

  @OnEvent('period.unlocked')
  async onPeriodUnlocked(payload: PeriodUnlockedPayload): Promise<void> {
    await this.setDaysLocked(payload.periodId, false);
  }

  private async setDaysLocked(
    periodId: string,
    locked: boolean,
  ): Promise<void> {
    const period = await this.prisma.db.orm.public.PayPeriod.where({
      id: periodId,
    }).first();
    if (!period) return;
    for (const workDate of enumerateDateRange(
      period.startDate,
      period.endDate,
    )) {
      await this.prisma.db.orm.public.AttendanceDay.where({
        workDate,
      }).updateAll({ locked });
    }
  }
}
