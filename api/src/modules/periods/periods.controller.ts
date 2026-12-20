import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  Query,
  Res,
} from '@nestjs/common';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { PeriodsService } from './periods.service.js';
import {
  type ListPeriodsQuery,
  listPeriodsQuerySchema,
  createPeriodSchema,
  type CreatePeriodInput,
} from './periods.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { NodeResponse } from '@nestjs/platform-node';

@Controller('periods')
export class PeriodsController {
  constructor(private readonly periods: PeriodsService) {}

  @Post()
  @RequirePermission('period:lock')
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: createPeriodSchema }) body: CreatePeriodInput,
  ) {
    return this.periods.create(actor, body.startDate, body.endDate);
  }

  @Get()
  @RequirePermission('period:export')
  @HttpCode(HttpStatus.OK)
  list(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listPeriodsQuerySchema }) query: ListPeriodsQuery,
  ) {
    return this.periods.list(actor, query);
  }

  @Get(':id')
  @RequirePermission('period:export')
  @HttpCode(HttpStatus.OK)
  get(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.periods.get(actor, id);
  }

  @Post(':id/lock')
  @RequirePermission('period:lock')
  @HttpCode(HttpStatus.OK)
  lock(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.periods.lock(actor, id);
  }

  @Post(':id/unlock')
  @RequirePermission('period:unlock')
  @HttpCode(HttpStatus.OK)
  unlock(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.periods.unlock(actor, id);
  }

  @Post(':id/export')
  @RequirePermission('period:export')
  @HttpCode(HttpStatus.OK)
  async export(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    const { csv, period } = await this.periods.export(actor, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="oas-${period.startDate}_${period.endDate}.csv"`,
    );
    return csv;
  }

  @Get(':id/summary')
  @RequirePermission('period:export')
  @HttpCode(HttpStatus.OK)
  summary(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.periods.summary(actor, id);
  }
}
