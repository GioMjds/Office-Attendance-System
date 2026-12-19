import { apiFetch } from '../client';
import { queryString } from '../query';
import type { Office, Paginated } from '../types';

export interface ListOfficesParams {
  page?: number;
  limit?: number;
}

export interface CreateOfficeInput {
  name: string;
  timezone: string;
}

export const officesApi = {
  list: (params: ListOfficesParams = {}) =>
    apiFetch<Paginated<Office>>(`/offices${queryString(params)}`),

  get: (id: string) => apiFetch<Office>(`/offices/${id}`),

  create: (input: CreateOfficeInput) =>
    apiFetch<Office>('/offices', { method: 'POST', body: input }),

  update: (id: string, input: Partial<CreateOfficeInput>) =>
    apiFetch<Office>(`/offices/${id}`, { method: 'PATCH', body: input }),
};
