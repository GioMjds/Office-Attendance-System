import { Injectable } from '@nestjs/common';
import type { HealthIndicatorResult } from '@nestjs/terminus';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Readiness probe for Postgres: runs a raw `SELECT 1` through the same
 * client the app queries with, so `up` means "this process can reach the
 * database", not merely that some server answers on the port.
 *
 * Terminus v12 indicators return `HealthIndicatorResult` objects directly
 * (there is no base class to extend), so this is a plain injectable whose
 * `pingCheck` is passed to `HealthCheckService.check([...])`.
 */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(private readonly prisma: PrismaService) {}

  async pingCheck(key: string): Promise<HealthIndicatorResult> {
    try {
      const plan = this.prisma.db.raw.sql`SELECT 1 AS ok`
        .returnsRow({ ok: 'pg/int4@1' })
        .build();
      await this.prisma.db.query(plan);
      return { [key]: { status: 'up' } };
    } catch {
      return { [key]: { status: 'down', message: 'Database unreachable' } };
    }
  }
}
