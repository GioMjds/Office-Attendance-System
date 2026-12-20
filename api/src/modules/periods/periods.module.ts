import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { ClockService } from '../../common/time/clock.service.js';
import { PeriodsService } from './periods.service.js';
import { PeriodsController } from './periods.controller.js';
import { SchedulesService } from '../schedules/schedules.service.js';
import { SchedulesModule } from '../schedules/schedules.module.js';

@Module({
  imports: [AuditModule, SchedulesModule],
  controllers: [PeriodsController],
  providers: [PeriodsService, ClockService],
})
export class PeriodsModule {}
