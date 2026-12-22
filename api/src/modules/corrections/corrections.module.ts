import { Module } from '@nestjs/common';
import { CorrectionsService } from './corrections.service.js';
import { CorrectionsController } from './corrections.controller.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { ClockService } from '../../common/time/clock.service.js';

@Module({
  imports: [AccessModule, AuditModule, SchedulesModule],
  controllers: [CorrectionsController],
  providers: [CorrectionsService, ClockService],
})
export class CorrectionsModule {}
