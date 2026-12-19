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
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { LeaveService } from './leave.service.js';
import { YearlyGrantService } from './yearly-grant.service.js';
import {
  createLeaveRequestSchema,
  createLeaveTypeSchema,
  decideLeaveRequestSchema,
  grantYearlySchema,
  leaveBalanceQuerySchema,
  listLeaveRequestsQuerySchema,
  listLeaveTypesQuerySchema,
  updateLeaveTypeSchema,
  type CreateLeaveRequestInput,
  type CreateLeaveTypeInput,
  type DecideLeaveRequestInput,
  type GrantYearlyInput,
  type LeaveBalanceQuery,
  type ListLeaveRequestsQuery,
  type ListLeaveTypesQuery,
  type UpdateLeaveTypeInput,
} from './leave.schema.js';

@Controller('leave')
export class LeaveController {
  constructor(
    private readonly leave: LeaveService,
    private readonly grants: YearlyGrantService,
  ) {}

  @Get('types')
  @RequirePermission('leave:read')
  @HttpCode(HttpStatus.OK)
  listLeaveTypes(
    @Query({ schema: listLeaveTypesQuerySchema }) query: ListLeaveTypesQuery,
  ) {
    return this.leave.listLeaveTypes(query);
  }

  @Get('types/:id')
  @RequirePermission('leave:read')
  @HttpCode(HttpStatus.OK)
  getLeaveType(@Param('id', { schema: uuidSchema }) id: string) {
    return this.leave.getLeaveType(id);
  }

  @Post('types')
  @RequirePermission('leave-policy:manage')
  @HttpCode(HttpStatus.CREATED)
  createLeaveType(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: createLeaveTypeSchema }) body: CreateLeaveTypeInput,
  ) {
    return this.leave.createLeaveType(actor, body);
  }

  @Patch('types/:id')
  @RequirePermission('leave-policy:manage')
  @HttpCode(HttpStatus.OK)
  updateLeaveType(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateLeaveTypeSchema }) body: UpdateLeaveTypeInput,
  ) {
    return this.leave.updateLeaveType(actor, id, body);
  }

  @Post('requests')
  @RequirePermission('leave:request')
  @HttpCode(HttpStatus.CREATED)
  createRequest(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: createLeaveRequestSchema }) body: CreateLeaveRequestInput,
  ) {
    return this.leave.createRequest(actor, body);
  }

  @Get('requests')
  @RequirePermission('leave:read')
  @HttpCode(HttpStatus.OK)
  listRequests(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listLeaveRequestsQuerySchema })
    query: ListLeaveRequestsQuery,
  ) {
    return this.leave.listRequests(actor, query);
  }

  @Get('requests/:id')
  @RequirePermission('leave:read')
  @HttpCode(HttpStatus.OK)
  getRequest(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.leave.getRequest(actor, id);
  }

  @Patch('requests/:id/decide')
  @RequirePermission('leave:approve')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: decideLeaveRequestSchema }) body: DecideLeaveRequestInput,
  ) {
    return this.leave.decide(actor, id, body);
  }

  @Post('requests/:id/cancel')
  @RequirePermission('leave:cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.leave.cancel(actor, id);
  }

  @Get('balances/:employeeId')
  @RequirePermission('leave:read')
  @HttpCode(HttpStatus.OK)
  getBalance(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('employeeId', { schema: uuidSchema }) employeeId: string,
    @Query({ schema: leaveBalanceQuerySchema }) query: LeaveBalanceQuery,
  ) {
    return this.leave.getBalance(actor, employeeId, query);
  }

  @Post('grants/yearly')
  @RequirePermission('leave-policy:manage')
  @HttpCode(HttpStatus.OK)
  grantYearly(@Body({ schema: grantYearlySchema }) body: GrantYearlyInput) {
    return this.grants.grantYearlyAllowances(body.year);
  }
}
