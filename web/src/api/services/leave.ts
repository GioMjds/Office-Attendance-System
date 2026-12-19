import { apiFetch } from '../client';
import { queryString } from '../query';
import type {
  LeaveBalanceResponse,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  Paginated,
  YearlyGrantResult,
} from '../types';

export interface ListLeaveTypesParams {
  page?: number;
  limit?: number;
}

export interface ListLeaveRequestsParams {
  employeeId?: string;
  leaveTypeId?: string;
  status?: LeaveStatus;
  page?: number;
  limit?: number;
}

export interface CreateLeaveRequestInput {
  leaveTypeId: string;
  /** YYYY-MM-DD. */
  startDate: string;
  /** YYYY-MM-DD. */
  endDate: string;
  reason?: string;
}

export interface DecideLeaveRequestInput {
  decision: 'approve' | 'reject';
  decisionNote?: string;
}

export interface CreateLeaveTypeInput {
  name: string;
  annualAllowance?: number;
  isPaid?: boolean;
  active?: boolean;
}

export const leaveApi = {
  types: (params: ListLeaveTypesParams = {}) =>
    apiFetch<Paginated<LeaveType>>(`/leave/types${queryString(params)}`),

  requests: (params: ListLeaveRequestsParams = {}) =>
    apiFetch<Paginated<LeaveRequest>>(`/leave/requests${queryString(params)}`),

  request: (id: string) => apiFetch<LeaveRequest>(`/leave/requests/${id}`),

  createRequest: (input: CreateLeaveRequestInput) =>
    apiFetch<LeaveRequest>('/leave/requests', {
      method: 'POST',
      body: input,
    }),

  decide: (id: string, input: DecideLeaveRequestInput) =>
    apiFetch<LeaveRequest>(`/leave/requests/${id}/decide`, {
      method: 'PATCH',
      body: input,
    }),

  cancel: (id: string) =>
    apiFetch<LeaveRequest>(`/leave/requests/${id}/cancel`, {
      method: 'POST',
    }),

  balance: (employeeId: string, leaveTypeId?: string) =>
    apiFetch<LeaveBalanceResponse>(
      `/leave/balances/${employeeId}${queryString({ leaveTypeId })}`,
    ),

  createType: (input: CreateLeaveTypeInput) =>
    apiFetch<LeaveType>('/leave/types', { method: 'POST', body: input }),

  updateType: (id: string, input: Partial<CreateLeaveTypeInput>) =>
    apiFetch<LeaveType>(`/leave/types/${id}`, { method: 'PATCH', body: input }),

  grantYearly: (year?: number) =>
    apiFetch<YearlyGrantResult>('/leave/grants/yearly', {
      method: 'POST',
      body: year === undefined ? {} : { year },
    }),
};
