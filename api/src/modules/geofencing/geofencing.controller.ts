import { Controller } from '@nestjs/common';
import { GeofencingService } from './geofencing.service.js';

@Controller('geofencing')
export class GeofencingController {
  constructor(private readonly geofencingService: GeofencingService) {}
}
