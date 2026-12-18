import { Module } from '@nestjs/common';
import { OfficesService } from './offices.service.js';

// The offices routes live in OfficesController, registered by EmployeesModule
// (it owns EmployeesService, which implements the office operations). This
// module only provides OfficesService for future office-scoped features.
@Module({
  providers: [OfficesService],
})
export class OfficesModule {}
