import { Module } from '@nestjs/common';
import { PeriodsService } from './periods.service.js';
import { PeriodsController } from './periods.controller.js';

@Module({
  controllers: [PeriodsController],
  providers: [PeriodsService],
})
export class PeriodsModule {}
