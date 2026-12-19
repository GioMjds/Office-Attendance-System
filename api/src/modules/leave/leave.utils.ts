// api/src/modules/leave/leave.utils.ts
import { toDateOnly } from '../../common/utils/date-only.js';
import type { Scope } from '../access/scope.service.js';
import {
  leaveRequestResponseSchema,
  leaveTypeResponseSchema,
  ledgerEntryResponseSchema,
} from './leave.schema.js';
import type {
  LeaveLedgerRow,
  LeaveRequestRow,
  LeaveTypeRow,
} from './leave.types.js';

/** Scope visibility for one employee (self / team = self + direct reports / all). Copy of the attendance/employees rule (D-6). */
export function isVisible(
  scope: Scope,
  e: { id: string; managerId: string | null },
): boolean {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'self') return e.id === scope.actorId;
  return e.id === scope.actorId || e.managerId === scope.actorId;
}

export function mapLeaveType(row: LeaveTypeRow) {
  return leaveTypeResponseSchema.parse({
    id: row.id,
    name: row.name,
    annualAllowance: row.annualAllowance,
    isPaid: row.isPaid,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export function mapLeaveRequest(row: LeaveRequestRow) {
  return leaveRequestResponseSchema.parse({
    id: row.id,
    employeeId: row.employeeId,
    leaveTypeId: row.leaveTypeId,
    startDate: toDateOnly(row.startDate),
    endDate: toDateOnly(row.endDate),
    days: row.days,
    reason: row.reason,
    status: row.status,
    approverId: row.approverId,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export function mapLedgerEntry(row: LeaveLedgerRow) {
  return ledgerEntryResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });
}
