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
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { DepartmentsService } from './departments.service.js';
import {
  createDepartmentSchema,
  listDepartmentsQuerySchema,
  updateDepartmentSchema,
  type CreateDepartmentInput,
  type ListDepartmentsQuery,
  type UpdateDepartmentInput,
} from './departments.schema.js';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('departments')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409)
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  listDepartments(
    @Query({ schema: listDepartmentsQuerySchema }) query: ListDepartmentsQuery,
  ) {
    return this.departments.listDepartments(query);
  }

  @Get(':id')
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  getDepartment(@Param('id', { schema: uuidSchema }) id: string) {
    return this.departments.getDepartment(id);
  }

  @Post()
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.CREATED)
  createDepartment(
    @Body({ schema: createDepartmentSchema }) body: CreateDepartmentInput,
  ) {
    return this.departments.createDepartment(body);
  }

  @Patch(':id')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  updateDepartment(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateDepartmentSchema }) body: UpdateDepartmentInput,
  ) { 
    return this.departments.updateDepartment(id, body);
  }
}
