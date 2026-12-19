import { Injectable, Logger } from '@nestjs/common';
import { YearlyGrantService } from './yearly-grant.service.js';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class YearlyGrantJob {
  private readonly logger = new Logger(YearlyGrantJob.name);
  private running: boolean = false;

  constructor(private readonly grants: YearlyGrantService) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handle(): Promise<void> {
    if (this.running) {
      this.logger.warn('Yearly grant already running; skipping this tick.');
      return;
    }

    this.running = true;

    try {
      const result = await this.grants.grantYearlyAllowances();
      this.logger.log(
        `Verify grant ${result.year}: granted=${result.granted} skipped=${result.skipped}`,
      );
    } catch (err) {
      this.logger.error(
        `Yearly grant failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
