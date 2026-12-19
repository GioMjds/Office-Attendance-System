import { apiFetch } from '../client';
import { queryString } from '../query';
import type {
  AttendanceDay,
  AttendancePunch,
  ClockResponse,
  CurrentAttendance,
  Paginated,
  PunchType,
} from '../types';

export interface ListDaysParams {
  employeeId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface ListPunchesParams {
  employeeId?: string;
  workDate?: string;
  page?: number;
  limit?: number;
}

export interface AdjustmentInput {
  employeeId: string;
  type: PunchType;
  /** ISO datetime. */
  occurredAt: string;
  /** YYYY-MM-DD. */
  workDate: string;
  reason: string;
  idempotencyKey: string;
}

export const attendanceApi = {
  current: () => apiFetch<CurrentAttendance>('/attendance/current'),

  clockIn: (idempotencyKey: string) =>
    apiFetch<ClockResponse>('/attendance/clock-in', {
      method: 'POST',
      body: { idempotencyKey },
    }),

  clockOut: (idempotencyKey: string) =>
    apiFetch<ClockResponse>('/attendance/clock-out', {
      method: 'POST',
      body: { idempotencyKey },
    }),

  adjust: (input: AdjustmentInput) =>
    apiFetch<ClockResponse>('/attendance/adjustments', {
      method: 'POST',
      body: input,
    }),

  days: (params: ListDaysParams = {}) =>
    apiFetch<Paginated<AttendanceDay>>(
      `/attendance/days${queryString(params)}`,
    ),

  day: (employeeId: string, workDate: string) =>
    apiFetch<AttendanceDay>(`/attendance/days/${employeeId}/${workDate}`),

  punches: (params: ListPunchesParams = {}) =>
    apiFetch<Paginated<AttendancePunch>>(
      `/attendance/punches${queryString(params)}`,
    ),
};
