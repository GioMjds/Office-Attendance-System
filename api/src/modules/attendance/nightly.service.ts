import { Injectable, Logger } from '@nestjs/common';
import { AttendanceService } from './attendance.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class NightlyService {
  private readonly logger = new Logger(NightlyService.name);
  private running: boolean = false;

  constructor(
    private readonly attendance: AttendanceService,
    private readonly clock: ClockService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handle(): Promise<void> {
    if (this.running) {
      this.logger.warn(
        'Nightly reconciliation already running; skipping this tick.',
      );
      return;
    }

    this.running = true;

    try {
      const processed = await this.attendance.reconcileDueDays(
        this.clock.now(),
      );
      this.logger.log(`Nightly reconciliation processed ${processed} day(s).`);
    } catch (err) {
      this.logger.error(
        `Nightly reconciliation failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
