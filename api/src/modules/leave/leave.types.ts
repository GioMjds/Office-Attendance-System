export interface LeaveTypeRow {
  id: string;
  name: string;
  annualAllowance: number;
  isPaid: boolean;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveRequestRow {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: string;
  approverId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LeaveLedgerRow {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  deltaDays: number;
  reason: string;
  requestId: string | null;
  grantYear: number | null;
  note: string | null;
  createdAt: Date;
}
