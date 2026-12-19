import { apiFetch } from '../client';
import { queryString } from '../query';
import type { Employee, EmployeeStatus, Paginated, Role } from '../types';

export interface ListEmployeesParams {
  status?: EmployeeStatus;
  role?: Role;
  officeId?: string;
  departmentId?: string;
  page?: number;
  limit?: number;
}

export interface CreateEmployeeInput {
  email: string;
  password: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  role?: Role;
  /** YYYY-MM-DD. */
  hireDate: string;
  officeId: string;
  departmentId?: string;
  managerId?: string | null;
}

export interface UpdateEmployeeInput {
  email?: string;
  employeeNo?: string;
  firstName?: string;
  lastName?: string;
  role?: Role;
  hireDate?: string;
  officeId?: string;
  departmentId?: string | null;
  managerId?: string | null;
}

export const employeesApi = {
  list: (params: ListEmployeesParams = {}) =>
    apiFetch<Paginated<Employee>>(`/employees${queryString(params)}`),

  get: (id: string) => apiFetch<Employee>(`/employees/${id}`),

  create: (input: CreateEmployeeInput) =>
    apiFetch<Employee>('/employees', { method: 'POST', body: input }),

  update: (id: string, input: UpdateEmployeeInput) =>
    apiFetch<Employee>(`/employees/${id}`, { method: 'PATCH', body: input }),

  deactivate: (id: string) =>
    apiFetch<Employee>(`/employees/${id}/deactivate`, { method: 'POST' }),

  reactivate: (id: string) =>
    apiFetch<Employee>(`/employees/${id}/reactivate`, { method: 'POST' }),
};
