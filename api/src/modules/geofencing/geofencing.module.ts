import { Module } from '@nestjs/common';
import { GeofencingService } from './geofencing.service.js';
import { GeofencingController } from './geofencing.controller.js';

@Module({
  controllers: [GeofencingController],
  providers: [GeofencingService],
})
export class GeofencingModule {}
