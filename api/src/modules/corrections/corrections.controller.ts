import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { CorrectionsService } from './corrections.service.js';
import {
  createCorrectionRequestSchema,
  decideCorrectionRequestSchema,
  listCorrectionRequestsQuerySchema,
  type CreateCorrectionRequestInput,
  type DecideCorrectionRequestInput,
  type ListCorrectionRequestsQuery,
} from './corrections.schema.js';

@ApiTags('corrections')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409, 422)
@Controller('corrections')
export class CorrectionsController {
  constructor(private readonly corrections: CorrectionsService) {}

  @Post('requests')
  @RequirePermission('correction:request')
  @HttpCode(HttpStatus.CREATED)
  createRequest(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: createCorrectionRequestSchema })
    body: CreateCorrectionRequestInput,
  ) {
    return this.corrections.createRequest(actor, body);
  }

  @Get('requests')
  @RequirePermission('correction:read')
  @HttpCode(HttpStatus.OK)
  listRequests(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listCorrectionRequestsQuerySchema })
    query: ListCorrectionRequestsQuery,
  ) {
    return this.corrections.listRequests(actor, query);
  }

  @Get('requests/:id')
  @RequirePermission('correction:read')
  @HttpCode(HttpStatus.OK)
  getRequest(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.corrections.getRequest(actor, id);
  }

  @ApiOperation({
    summary:
      'Approve or reject a correction request (decision-time eligibility)',
    description:
      'Only the requester’s current manager, HR, or super_admin may decide — never the requester (403 FORBIDDEN_CORRECTION_DECISION). Approval inserts source=correction punches and recomputes the day via event; locked periods reject with 409 DAY_LOCKED.',
  })
  @Patch('requests/:id/decide')
  @RequirePermission('correction:approve')
  @HttpCode(HttpStatus.OK)
  decideRequest(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: decideCorrectionRequestSchema })
    body: DecideCorrectionRequestInput,
  ) {
    return this.corrections.decide(actor, id, body);
  }

  @ApiOperation({
    summary:
      'Cancel a pending correction request (requester, or HR/super_admin)',
    description:
      'Only pending requests can be cancelled. Approved corrections are final — their punches are immutable.',
  })
  @Post('requests/:id/cancel')
  @RequirePermission('correction:cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.corrections.cancel(actor, id);
  }
}
