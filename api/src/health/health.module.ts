import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller.js';
import { DatabaseHealthIndicator } from './database.health-indicator.js';

@Module({
  imports: [TerminusModule],
  providers: [DatabaseHealthIndicator],
  controllers: [HealthController],
})
export class HealthModule {}
