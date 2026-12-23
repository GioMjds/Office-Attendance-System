import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { IdempotencyModule } from '@nestjs/idempotency';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from './common/guards/permissions.guard.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { validateEnv } from './config/env.schema.js';
import { PrismaModule } from './database/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { SchedulesModule } from './modules/schedules/schedules.module.js';
import { AttendanceModule } from './modules/attendance/attendance.module.js';
import { LeaveModule } from './modules/leave/leave.module.js';
import { PeriodsModule } from './modules/periods/periods.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { OfficesModule } from './modules/offices/offices.module.js';
import { DepartmentsModule } from './modules/departments/departments.module.js';
import { CorrectionsModule } from './modules/corrections/corrections.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OvertimeModule } from './modules/overtime/overtime.module.js';
import { GeofencingModule } from './modules/geofencing/geofencing.module.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 60,
      },
    ]),
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      cache: true,
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    IdempotencyModule.forRoot({ allowInMemoryStorage: true }),
    PrismaModule,
    HealthModule,
    AuthModule,
    AccessModule,
    EmployeesModule,
    SchedulesModule,
    AttendanceModule,
    LeaveModule,
    PeriodsModule,
    AuditModule,
    OfficesModule,
    DepartmentsModule,
    CorrectionsModule,
    NotificationsModule,
    OvertimeModule,
    GeofencingModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggerMiddleware).forRoutes('{*splat}');
  }
}
