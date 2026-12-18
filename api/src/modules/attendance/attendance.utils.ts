import { Scope } from '../access/scope.service.js';
import {
  attendanceDayResponseSchema,
  punchResponseSchema,
} from './attendance.schema.js';
import type { AttendanceDayRow, PunchRow } from './attendance.types.js';

export function isVisible(
  scope: Scope,
  e: { id: string; managerId: string | null },
): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'self') return e.id === scope.actorId;
  return e.id === scope.actorId || e.managerId === scope.actorId;
}

export function mapPunch(row: PunchRow) {
  return punchResponseSchema.parse({
    ...row,
    type: row.type,
    source: row.source,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  });
}

export function mapDay(row: AttendanceDayRow) {
  return attendanceDayResponseSchema.parse({
    ...row,
    status: row.status,
    shift: row.shift,
    firstIn: row.firstIn?.toISOString() ?? null,
    lastOut: row.lastOut?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
