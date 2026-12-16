import { Controller } from '@nestjs/common';
import { LeaveService } from './leave.service.js';

@Controller('leave')
export class LeaveController {
  constructor(private readonly leaveService: LeaveService) {}
}
