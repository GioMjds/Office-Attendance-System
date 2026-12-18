import { Module } from '@nestjs/common';
import { CorrectionsService } from './corrections.service.js';
import { CorrectionsController } from './corrections.controller.js';

@Module({
  controllers: [CorrectionsController],
  providers: [CorrectionsService],
})
export class CorrectionsModule {}
