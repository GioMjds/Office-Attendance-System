import { Module } from '@nestjs/common';
import { AttendanceService } from './attendance.service.js';
import { AttendanceController } from './attendance.controller.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { PunchService } from './punch.service.js';
import { NightlyService } from './nightly.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import { LeaveEventsListener } from './leave-events.listener.js';
import { PeriodEventsListener } from './period-events.listener.js';
import { CorrectionEventsListener } from './correction-events.listener.js';

@Module({
  imports: [AccessModule, AuditModule, SchedulesModule],
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    PunchService,
    NightlyService,
    ClockService,
    LeaveEventsListener,
    PeriodEventsListener,
    CorrectionEventsListener,
  ],
  exports: [AttendanceService],
})
export class AttendanceModule {}
