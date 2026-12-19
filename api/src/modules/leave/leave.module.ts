import { Module } from '@nestjs/common';
import { ClockService } from '../../common/time/clock.service.js';
import { LeaveService } from './leave.service.js';
import { LeaveController } from './leave.controller.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { YearlyGrantService } from './yearly-grant.service.js';
import { YearlyGrantJob } from './yearly-grant.job.js';

@Module({
  imports: [AccessModule, AuditModule, SchedulesModule],
  controllers: [LeaveController],
  providers: [LeaveService, YearlyGrantService, YearlyGrantJob, ClockService],
  exports: [LeaveService, YearlyGrantService],
})
export class LeaveModule {}
