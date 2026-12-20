import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { type AuditFilterInput, auditFilterSchema } from './audit.schema.js';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('audit')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403)
@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @ApiOperation({
    summary: 'List audit logs (HR / super_admin only)',
    description:
      'Filters: actorId, entity, action, from/to (inclusive UTC days). Newest first, standard pagination envelope.',
  })
  @Get('logs')
  @RequirePermission('audit:read')
  @HttpCode(HttpStatus.OK)
  logs(@Query({ schema: auditFilterSchema }) query: AuditFilterInput) {
    return this.audit.listLogs(query);
  }
}
