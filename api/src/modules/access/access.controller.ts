import { Controller } from '@nestjs/common';
import { AccessService } from './access.service.js';

@Controller('access')
export class AccessController {
  constructor(private readonly accessService: AccessService) {}
}
