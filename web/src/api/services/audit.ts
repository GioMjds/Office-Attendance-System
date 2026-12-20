import { apiFetch } from '../client';
import { queryString } from '../query';
import type { AuditLog, Paginated } from '../types';

export interface ListAuditLogsParams {
  actorId?: string;
  entity?: string;
  action?: string;
  /** YYYY-MM-DD, inclusive (UTC day bounds on the API). */
  from?: string;
  /** YYYY-MM-DD, inclusive. */
  to?: string;
  page?: number;
  limit?: number;
}

export const auditApi = {
  logs: (params: ListAuditLogsParams = {}) =>
    apiFetch<Paginated<AuditLog>>(`/audit/logs${queryString(params)}`),
};
