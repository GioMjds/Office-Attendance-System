import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AttendanceService } from './attendance.service.js';
import { PunchService } from './punch.service.js';
import {
  adjustmentSchema,
  clockPunchSchema,
  listDaysQuerySchema,
  listPunchesQuerySchema,
  type AdjustmentInput,
  type ClockPunchInput,
  type ListDaysQuery,
  type ListPunchesQuery,
} from './attendance.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { isoDateSchema } from '../../common/schemas/iso-date.schema.js';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('attendance')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409, 422)
@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly punches: PunchService,
  ) {}

  @ApiOperation({
    summary: 'Clock in now (server time); idempotent per idempotencyKey',
    description:
      'Rejects a second open session (409 OPEN_SESSION_EXISTS) and writes into locked periods (409 DAY_LOCKED).',
  })
  @Post('clock-in')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockIn(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockIn(actor, body);
  }

  @ApiOperation({
    summary: 'Clock out now, closing the open session',
    description:
      'Rejects without an open session (409 NO_OPEN_SESSION). The work date follows the clock-in, including overnight shifts.',
  })
  @Post('clock-out')
  @RequirePermission('attendance:punch')
  @HttpCode(HttpStatus.OK)
  clockOut(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: clockPunchSchema }) body: ClockPunchInput,
  ) {
    return this.punches.clockOut(actor, body);
  }

  @ApiOperation({
    summary: 'HR adjustment punch (audited, reason required)',
    description:
      'Adds an immutable punch with source=adjustment and recomputes the day. Locked days reject with 409 DAY_LOCKED.',
  })
  @Post('adjustments')
  @RequirePermission('attendance:adjust')
  @HttpCode(HttpStatus.CREATED)
  adjust(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: adjustmentSchema }) body: AdjustmentInput,
  ) {
    return this.punches.adjust(actor, body);
  }

  @Get('current')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  getCurrent(@CurrentActor() actor: AuthenticatedActor) {
    return this.attendance.getCurrent(actor);
  }

  @Get('days')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listDays(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listDaysQuerySchema }) query: ListDaysQuery,
  ) {
    return this.attendance.listDays(actor, query);
  }

  @Get('days/:employeeId/:workDate')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  getDay(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('employeeId', { schema: uuidSchema }) employeeId: string,
    @Param('workDate', { schema: isoDateSchema }) workDate: string,
  ) {
    return this.attendance.getDay(actor, employeeId, workDate);
  }

  @Get('punches')
  @RequirePermission('attendance:read')
  @HttpCode(HttpStatus.OK)
  listPunches(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listPunchesQuerySchema }) query: ListPunchesQuery,
  ) {
    return this.attendance.listPunches(actor, query);
  }
}
