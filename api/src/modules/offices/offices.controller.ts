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
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import type { PaginationQuery } from '../../common/pagination/pagination.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { EmployeesService } from '../employees/employees.service.js';
import {
  createOfficeSchema,
  updateOfficeSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from '../employees/employees.schema.js';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('offices')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409)
@Controller('offices')
export class OfficesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  listOffices(
    @Query({ schema: paginationQuerySchema }) query: PaginationQuery,
  ) {
    return this.employees.listOffices(query);
  }

  @Get(':id')
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  getOffice(@Param('id', { schema: uuidSchema }) id: string) {
    return this.employees.getOffice(id);
  }

  @Post()
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.CREATED)
  createOffice(@Body({ schema: createOfficeSchema }) body: CreateOfficeInput) {
    return this.employees.createOffice(body);
  }

  @Patch(':id')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  updateOffice(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateOfficeSchema }) body: UpdateOfficeInput,
  ) {
    return this.employees.updateOffice(id, body);
  }
}
