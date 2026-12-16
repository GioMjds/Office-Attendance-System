import { Controller } from '@nestjs/common';
import { PeriodsService } from './periods.service.js';

@Controller('periods')
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}
}
