interface CorrectionEventPayload {
  requestId: string;
  employeeId: string;
}

export interface CorrectionApprovedPayload extends CorrectionEventPayload {
  workDate: string;
}

export interface CorrectionRequestedPayload extends CorrectionEventPayload {
  managerId: string | null;
}

export interface CorrectionRejectedPayload extends CorrectionEventPayload {}

export interface CorrectionCancelledPayload extends CorrectionEventPayload {}
