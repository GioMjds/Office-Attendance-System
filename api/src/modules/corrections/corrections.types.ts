export interface CorrectionRequestRow {
  id: string;
  employeeId: string;
  workDate: string;
  proposedIn: Date | null;
  proposedOut: Date | null;
  reason: string;
  status: string;
  approverId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}
