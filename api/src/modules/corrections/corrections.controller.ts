import { Controller } from '@nestjs/common';
import { CorrectionsService } from './corrections.service.js';

@Controller('corrections')
export class CorrectionsController {
  constructor(private readonly correctionsService: CorrectionsService) {}
}
