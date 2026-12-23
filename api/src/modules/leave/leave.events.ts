interface LeaveEventPayload {
  requestId: string;
  employeeId: string;
}

export interface LeaveApprovedPayload extends LeaveEventPayload {
  startDate: string;
  endDate: string;
}

export type LeaveCancelledPayload = LeaveApprovedPayload;

export interface LeaveRequestedPayload extends LeaveEventPayload {
  managerId: string | null;
}

export type LeaveRejectedPayload = LeaveEventPayload;
