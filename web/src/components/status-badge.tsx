import type { AttendanceStatus, LeaveStatus, PeriodStatus } from '@/api/types';
import {
  attendanceStatusLabel,
  leaveStatusLabel,
  periodStatusLabel,
} from '@/lib/labels';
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

const PERIOD_TONES: Record<PeriodStatus, BadgeTone> = {
  open: 'warning',
  locked: 'info',
  exported: 'positive',
};

export function AttendanceStatusBadge({
  status,
}: {
  status: AttendanceStatus;
}) {
  return (
    <Badge tone={ATTENDANCE_TONES[status]}>
      {attendanceStatusLabel(status)}
    </Badge>
  );
}

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  return <Badge tone={LEAVE_TONES[status]}>{leaveStatusLabel(status)}</Badge>;
}

export function PeriodStatusBadge({ status }: { status: PeriodStatus }) {
  return <Badge tone={PERIOD_TONES[status]}>{periodStatusLabel(status)}</Badge>;
}
