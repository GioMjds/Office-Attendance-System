import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  HealthCheck,
  HealthCheckService,
  DiskHealthIndicator,
} from '@nestjs/terminus';
import { Public } from '../common/decorators/public.decorator.js';
import { DatabaseHealthIndicator } from './database.health-indicator.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly disk: DiskHealthIndicator,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  @ApiOperation({ summary: 'Liveness probe (no dependency checks)' })
  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @ApiOperation({
    summary: 'Readiness probe (storage + database ping)',
  })
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () =>
        this.disk
          .checkStorage('storage', { path: '/', thresholdPercent: 0.9 })
          .degradedOnFailure(),
      () => this.database.pingCheck('database'),
    ]);
  }
}
