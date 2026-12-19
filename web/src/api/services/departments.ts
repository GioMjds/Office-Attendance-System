import { apiFetch } from '../client';
import { queryString } from '../query';
import type { Department, Paginated } from '../types';

export interface ListDepartmentsParams {
  officeId?: string;
  page?: number;
  limit?: number;
}

export interface CreateDepartmentInput {
  name: string;
  officeId: string;
}

export const departmentsApi = {
  list: (params: ListDepartmentsParams = {}) =>
    apiFetch<Paginated<Department>>(`/departments${queryString(params)}`),

  get: (id: string) => apiFetch<Department>(`/departments/${id}`),

  create: (input: CreateDepartmentInput) =>
    apiFetch<Department>('/departments', { method: 'POST', body: input }),

  update: (id: string, input: Partial<CreateDepartmentInput>) =>
    apiFetch<Department>(`/departments/${id}`, {
      method: 'PATCH',
      body: input,
    }),
};
