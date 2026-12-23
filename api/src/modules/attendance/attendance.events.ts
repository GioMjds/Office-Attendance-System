export interface PunchRecordedPayload {
  punchId: string;
  employeeId: string;
  workDate: string;
}

export interface AdjustmentRecordedPayload extends PunchRecordedPayload {
  adjustedById: string;
}

export interface IncompleteDayPayload extends Omit<
  PunchRecordedPayload,
  'punchId'
> {}
