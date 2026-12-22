import { toDateOnly } from '../../common/utils/date-only.js';
import type { Scope } from '../access/scope.service.js';
import { correctionRequestResponseSchema } from './corrections.schema.js';
import type { CorrectionRequestRow } from './corrections.types.js';

export function isVisible(
  scope: Scope,
  e: { id: string; managerId: string | null },
): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'self') return e.id === scope.actorId;
  return e.id === scope.actorId || e.managerId === scope.actorId;
}

export function mapCorrectionRequest(row: CorrectionRequestRow) {
  return correctionRequestResponseSchema.parse({
    id: row.id,
    employeeId: row.employeeId,
    workDate: toDateOnly(row.workDate),
    proposedIn: row.proposedIn?.toISOString() ?? null,
    proposedOut: row.proposedOut?.toISOString() ?? null,
    reason: row.reason,
    status: row.status,
    approverId: row.approverId,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
