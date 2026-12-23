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
import { OfficesService } from './offices.service.js';
import {
  createOfficeSchema,
  updateOfficeSchema,
  type CreateOfficeInput,
  type UpdateOfficeInput,
} from './offices.schema.js';

@Controller('offices')
export class OfficesController {
  constructor(private readonly offices: OfficesService) {}

  @Get()
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  listOffices(
    @Query({ schema: paginationQuerySchema }) query: PaginationQuery,
  ) {
    return this.offices.listOffices(query);
  }

  @Get(':id')
  @RequirePermission('employees:read')
  @HttpCode(HttpStatus.OK)
  getOffice(@Param('id', { schema: uuidSchema }) id: string) {
    return this.offices.getOffice(id);
  }

  @Post()
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.CREATED)
  createOffice(@Body({ schema: createOfficeSchema }) body: CreateOfficeInput) {
    return this.offices.createOffice(body);
  }

  @Patch(':id')
  @RequirePermission('employees:manage')
  @HttpCode(HttpStatus.OK)
  updateOffice(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateOfficeSchema }) body: UpdateOfficeInput,
  ) {
    return this.offices.updateOffice(id, body);
  }
}
