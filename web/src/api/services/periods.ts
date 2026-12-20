import { apiFetch } from '../client';
import { queryString } from '../query';
import type {
  LockPeriodResponse,
  Paginated,
  PayPeriod,
  PeriodSummary,
} from '../types';

export interface ListPeriodsParams {
  page?: number;
  limit?: number;
}

export interface CreatePeriodInput {
  /** YYYY-MM-DD; the API only accepts full calendar months. */
  startDate: string;
  /** YYYY-MM-DD. */
  endDate: string;
}

export const periodsApi = {
  list: (params: ListPeriodsParams = {}) =>
    apiFetch<Paginated<PayPeriod>>(`/periods${queryString(params)}`),

  get: (id: string) => apiFetch<PayPeriod>(`/periods/${id}`),

  create: (input: CreatePeriodInput) =>
    apiFetch<PayPeriod>('/periods', { method: 'POST', body: input }),

  lock: (id: string) =>
    apiFetch<LockPeriodResponse>(`/periods/${id}/lock`, { method: 'POST' }),

  unlock: (id: string) =>
    apiFetch<PayPeriod>(`/periods/${id}/unlock`, { method: 'POST' }),

  summary: (id: string) => apiFetch<PeriodSummary>(`/periods/${id}/summary`),

  /** Raw CSV text; the caller turns it into a download. `apiFetch` already
   * falls back to plain text when the body is not JSON. */
  exportCsv: (id: string) =>
    apiFetch<string>(`/periods/${id}/export`, { method: 'POST' }),
};
