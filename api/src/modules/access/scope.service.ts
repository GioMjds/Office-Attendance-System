import { Injectable } from '@nestjs/common';
import type { AuthenticatedActor } from '../../common/types/permissions.js';

export type ScopeKind = 'self' | 'team' | 'all';

/**
 * Whose data an actor may touch. Permission says WHAT an actor may do;
 * scope says TO WHOM. Repositories apply this descriptor to every read and
 * every target-specific write — the service itself never touches the
 * database (M1 design rule), so it stays unit-testable per role.
 *
 * Payroll maps to `self` here; the stricter locked-periods-only restriction
 * for payroll is applied by the periods/attendance read paths in M3/M5,
 * not by a fourth scope kind.
 */
export interface Scope {
  readonly kind: ScopeKind;
  readonly actorId: string;
}

@Injectable()
export class ScopeService {
  forActor(actor: AuthenticatedActor): Scope {
    switch (actor.role) {
      case 'hr':
        return { kind: 'all', actorId: actor.employeeId };
      case 'manager':
        return { kind: 'team', actorId: actor.employeeId };
      case 'employee':
      case 'payroll':
        return { kind: 'self', actorId: actor.employeeId };
      default:
        // Unknown role (for example a stale token): fail closed to `self`.
        return { kind: 'self', actorId: actor.employeeId };
    }
  }
}
