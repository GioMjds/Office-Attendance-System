import { Module } from '@nestjs/common';
import { OfficesService } from './offices.service.js';
import { OfficesController } from './offices.controller.js';

@Module({
  controllers: [OfficesController],
  providers: [OfficesService],
})
export class OfficesModule {}
