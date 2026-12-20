import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { type AuditFilterInput, auditFilterSchema } from './audit.schema.js';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('logs')
  @RequirePermission('audit:read')
  @HttpCode(HttpStatus.OK)
  logs(@Query({ schema: auditFilterSchema }) query: AuditFilterInput) {
    return this.audit.listLogs(query);
  }
}
