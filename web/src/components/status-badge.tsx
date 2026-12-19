import type { AttendanceStatus, LeaveStatus } from '@/api/types';
import { Badge } from './badge';
import type { BadgeTone } from './badge';

const ATTENDANCE_TONES: Record<AttendanceStatus, BadgeTone> = {
  present: 'positive',
  late: 'warning',
  absent: 'negative',
  on_leave: 'info',
  holiday: 'neutral',
  incomplete: 'warning',
};

const LEAVE_TONES: Record<LeaveStatus, BadgeTone> = {
  pending: 'warning',
  approved: 'positive',
  rejected: 'negative',
  cancelled: 'neutral',
};

export function AttendanceStatusBadge({
  status,
}: {
  status: AttendanceStatus;
}) {
  return (
    <Badge tone={ATTENDANCE_TONES[status]}>{status.replace('_', ' ')}</Badge>
  );
}

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  return <Badge tone={LEAVE_TONES[status]}>{status}</Badge>;
}
