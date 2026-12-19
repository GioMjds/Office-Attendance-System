import { apiFetch } from '../client';
import { queryString } from '../query';
import type {
  Holiday,
  Paginated,
  ShiftAssignment,
  ShiftTemplate,
} from '../types';

export interface ListShiftTemplatesParams {
  page?: number;
  limit?: number;
}

export interface ListAssignmentsParams {
  employeeId?: string;
  page?: number;
  limit?: number;
}

export interface ListHolidaysParams {
  officeId?: string;
  page?: number;
  limit?: number;
}

export interface CreateShiftTemplateInput {
  name: string;
  /** HH:mm. */
  startTime: string;
  /** HH:mm. */
  endTime: string;
  crossesMidnight?: boolean;
  graceMinutes?: number;
  breakMinutes?: number;
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  workingDays: number[];
  active?: boolean;
}

export interface CreateAssignmentInput {
  employeeId: string;
  shiftTemplateId: string;
  /** YYYY-MM-DD. */
  effectiveFrom: string;
  /** YYYY-MM-DD. */
  effectiveTo?: string | null;
}

export interface UpdateAssignmentInput {
  shiftTemplateId?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface CreateHolidayInput {
  officeId: string;
  /** YYYY-MM-DD. */
  date: string;
  name: string;
}

export const schedulesApi = {
  shiftTemplates: (params: ListShiftTemplatesParams = {}) =>
    apiFetch<Paginated<ShiftTemplate>>(
      `/schedules/shift-templates${queryString(params)}`,
    ),
  shiftTemplate: (id: string) =>
    apiFetch<ShiftTemplate>(`/schedules/shift-templates/${id}`),

  createShiftTemplate: (input: CreateShiftTemplateInput) =>
    apiFetch<ShiftTemplate>('/schedules/shift-templates', {
      method: 'POST',
      body: input,
    }),
  updateShiftTemplate: (id: string, input: Partial<CreateShiftTemplateInput>) =>
    apiFetch<ShiftTemplate>(`/schedules/shift-templates/${id}`, {
      method: 'PATCH',
      body: input,
    }),

  assignments: (params: ListAssignmentsParams = {}) =>
    apiFetch<Paginated<ShiftAssignment>>(
      `/schedules/assignments${queryString(params)}`,
    ),
  assignment: (id: string) =>
    apiFetch<ShiftAssignment>(`/schedules/assignments/${id}`),
  createAssignment: (input: CreateAssignmentInput) =>
    apiFetch<ShiftAssignment>('/schedules/assignments', {
      method: 'POST',
      body: input,
    }),
  updateAssignment: (id: string, input: UpdateAssignmentInput) =>
    apiFetch<ShiftAssignment>(`/schedules/assignments/${id}`, {
      method: 'PATCH',
      body: input,
    }),

  holidays: (params: ListHolidaysParams = {}) =>
    apiFetch<Paginated<Holiday>>(`/schedules/holidays${queryString(params)}`),
  createHoliday: (input: CreateHolidayInput) =>
    apiFetch<Holiday>('/schedules/holidays', { method: 'POST', body: input }),
  updateHoliday: (
    id: string,
    input: Pick<Partial<CreateHolidayInput>, 'date' | 'name'>,
  ) =>
    apiFetch<Holiday>(`/schedules/holidays/${id}`, {
      method: 'PATCH',
      body: input,
    }),
};
