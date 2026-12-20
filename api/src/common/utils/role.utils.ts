import { AuthenticatedActor } from '../types/permissions.js';

export function canViewOpenPeriod(actor: AuthenticatedActor): boolean {
  return actor.role === 'hr' || actor.role === 'super_admin';
}
