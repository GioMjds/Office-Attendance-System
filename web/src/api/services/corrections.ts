import { apiFetch } from '../client';
import { queryString } from '../query';
import type { CorrectionRequest, CorrectionStatus, Paginated } from '../types';

export interface ListCorrectionRequestsParams {
  employeeId?: string;
  status?: CorrectionStatus;
  page?: number;
  limit?: number;
}

export interface CreateCorrectionRequestInput {
  /** YYYY-MM-DD. */
  workDate: string;
  /** ISO datetime. At least one of proposedIn/proposedOut is required. */
  proposedIn?: string;
  /** ISO datetime. At least one of proposedIn/proposedOut is required. */
  proposedOut?: string;
  reason: string;
}

export interface DecideCorrectionRequestInput {
  decision: 'approve' | 'reject';
  decisionNote?: string;
}

export const correctionsApi = {
  requests: (params: ListCorrectionRequestsParams = {}) =>
    apiFetch<Paginated<CorrectionRequest>>(
      `/corrections/requests${queryString(params)}`,
    ),

  request: (id: string) =>
    apiFetch<CorrectionRequest>(`/corrections/requests/${id}`),

  createRequest: (input: CreateCorrectionRequestInput) =>
    apiFetch<CorrectionRequest>('/corrections/requests', {
      method: 'POST',
      body: input,
    }),

  decide: (id: string, input: DecideCorrectionRequestInput) =>
    apiFetch<CorrectionRequest>(`/corrections/requests/${id}/decide`, {
      method: 'PATCH',
      body: input,
    }),

  cancel: (id: string) =>
    apiFetch<CorrectionRequest>(`/corrections/requests/${id}/cancel`, {
      method: 'POST',
    }),
};
