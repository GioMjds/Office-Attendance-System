import { Module } from '@nestjs/common';
import { OvertimeService } from './overtime.service.js';
import { OvertimeController } from './overtime.controller.js';

@Module({
  controllers: [OvertimeController],
  providers: [OvertimeService],
})
export class OvertimeModule {}
