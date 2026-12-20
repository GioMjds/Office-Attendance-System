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
import { EmployeesService } from './employees.service.js';
import {
  createEmployeeSchema,
  listEmployeesQuerySchema,
  updateEmployeeSchema,
  type CreateEmployeeInput,
  type ListEmployeesQuery,
  type UpdateEmployeeInput,
} from './employees.schema.js';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('employees')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409, 422)
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  listEmployees(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listEmployeesQuerySchema }) query: ListEmployeesQuery,
  ) {
    return this.employees.listEmployees(actor, query);
  }

  @Get(':id')
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  getEmployee(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.employees.getEmployee(actor, id);
  }

  @Post()
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.CREATED)
  createEmployee(
    @CurrentActor() actor: AuthenticatedActor,
    @Body({ schema: createEmployeeSchema }) body: CreateEmployeeInput,
  ) {
    return this.employees.createEmployee(actor, body);
  }

  @Patch(':id')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  updateEmployee(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateEmployeeSchema }) body: UpdateEmployeeInput,
  ) {
    return this.employees.updateEmployee(actor, id, body);
  }

  @Post(':id/deactivate')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  deactivateEmployee(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.employees.deactivateEmployee(actor, id);
  }

  @Post(':id/reactivate')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  reactivateEmployee(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.employees.reactivateEmployee(actor, id);
  }
}
