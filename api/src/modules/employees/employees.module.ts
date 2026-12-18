import { Module } from '@nestjs/common';
import { EmployeesService } from './employees.service.js';
import { EmployeesController } from './employees.controller.js';
import { AccessModule } from '../access/access.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ClockService } from '../../common/time/clock.service.js';
import { OfficesController } from '../offices/offices.controller.js';
import { DepartmentsController } from '../departments/departments.controller.js';

@Module({
  imports: [AccessModule, AuditModule],
  controllers: [EmployeesController, OfficesController, DepartmentsController],
  providers: [EmployeesService, ClockService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
