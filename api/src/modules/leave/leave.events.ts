export interface LeaveApprovedPayload {
  requestId: string;
  employeeId: string;
  startDate: string;
  endDate: string;
}

export interface LeaveCancelledPayload extends LeaveApprovedPayload {}
