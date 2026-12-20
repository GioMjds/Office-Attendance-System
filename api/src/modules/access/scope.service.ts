import { Injectable } from '@nestjs/common';
import type { AuthenticatedActor } from '../../common/types/permissions.js';

export type ScopeKind = 'self' | 'team' | 'all';

export interface Scope {
  readonly kind: ScopeKind;
  readonly actorId: string;
}

@Injectable()
export class ScopeService {
  forActor(actor: AuthenticatedActor): Scope {
    switch (actor.role) {
      case 'hr':
      case 'super_admin':
        return { kind: 'all', actorId: actor.employeeId };
      case 'manager':
        return { kind: 'team', actorId: actor.employeeId };
      case 'employee':
      case 'payroll':
        return { kind: 'self', actorId: actor.employeeId };
      default:
        return { kind: 'self', actorId: actor.employeeId };
    }
  }
}
