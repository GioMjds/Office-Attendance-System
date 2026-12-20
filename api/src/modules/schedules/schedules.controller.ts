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
import { SchedulesService } from './schedules.service.js';
import {
  createAssignmentSchema,
  createHolidaySchema,
  createShiftTemplateSchema,
  listAssignmentsQuerySchema,
  listHolidaysQuerySchema,
  listShiftTemplatesQuerySchema,
  updateAssignmentSchema,
  updateHolidaySchema,
  updateShiftTemplateSchema,
  type ListShiftTemplatesQuery,
  type CreateAssignmentInput,
  type CreateHolidayInput,
  type CreateShiftTemplateInput,
  type ListAssignmentsQuery,
  type ListHolidaysQuery,
  type UpdateAssignmentInput,
  type UpdateHolidayInput,
  type UpdateShiftTemplateInput,
} from './schedules.schema.js';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('schedules')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404, 409, 422)
@Controller('schedules')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Get('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listShiftTemplates(
    @Query({ schema: listShiftTemplatesQuerySchema })
    query: ListShiftTemplatesQuery,
  ) {
    return this.schedules.listShiftTemplates(query);
  }

  @Get('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getShiftTemplate(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getShiftTemplate(id);
  }

  @Post('shift-templates')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createShiftTemplate(
    @Body({ schema: createShiftTemplateSchema }) body: CreateShiftTemplateInput,
  ) {
    return this.schedules.createShiftTemplate(body);
  }

  @Patch('shift-templates/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateShiftTemplate(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateShiftTemplateSchema }) body: UpdateShiftTemplateInput,
  ) {
    return this.schedules.updateShiftTemplate(id, body);
  }

  @Get('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listAssignments(
    @Query({ schema: listAssignmentsQuerySchema }) query: ListAssignmentsQuery,
  ) {
    return this.schedules.listAssignments(query);
  }

  @Get('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  getAssignment(@Param('id', { schema: uuidSchema }) id: string) {
    return this.schedules.getAssignment(id);
  }

  @Post('assignments')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createAssignment(
    @Body({ schema: createAssignmentSchema }) body: CreateAssignmentInput,
  ) {
    return this.schedules.createAssignment(body);
  }

  @Patch('assignments/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateAssignment(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateAssignmentSchema }) body: UpdateAssignmentInput,
  ) {
    return this.schedules.updateAssignment(id, body);
  }

  @Get('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  listHolidays(
    @Query({ schema: listHolidaysQuerySchema }) query: ListHolidaysQuery,
  ) {
    return this.schedules.listHolidays(query);
  }

  @Post('holidays')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.CREATED)
  createHoliday(
    @Body({ schema: createHolidaySchema }) body: CreateHolidayInput,
  ) {
    return this.schedules.createHoliday(body);
  }

  @Patch('holidays/:id')
  @RequirePermission('schedules:manage')
  @HttpCode(HttpStatus.OK)
  updateHoliday(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: updateHolidaySchema }) body: UpdateHolidayInput,
  ) {
    return this.schedules.updateHoliday(id, body);
  }
}
