import { useEffect, useRef, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { ApiError } from '@/api/client';
import { attendanceApi } from '@/api/services/attendance';
import { useAuth } from '@/auth/use-auth';
import { Badge } from '@/components/badge';
import { Button } from '@/components/ui/button';
import { formatMinutes, formatTime } from '@/lib/format';
import { attendanceStatusLabel } from '@/lib/labels';
import { hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
});

function DashboardPage() {
  const session = useAuth();
  const employee = session.employee;

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Welcome back{employee ? `, ${employee.firstName}` : ''}.
        </p>
      </div>
      <TimeClockCard />
    </section>
  );
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function TimeClockCard() {
  const session = useAuth();
  const employee = session.employee;
  const canPunch = hasPermission(employee?.role, 'attendance:punch');
  const now = useNow();
  const queryClient = useQueryClient();

  const current = useQuery({
    queryKey: ['attendance', 'current'],
    queryFn: attendanceApi.current,
    refetchInterval: 60_000,
  });

  // One idempotency key per punch intent: a retried clock-in/out after a
  // network failure replays instead of creating a second punch.
  const intentKey = useRef<string | null>(null);
  const punch = useMutation({
    mutationFn: (type: 'in' | 'out') => {
      intentKey.current ??= crypto.randomUUID();
      const key = intentKey.current;
      return type === 'in'
        ? attendanceApi.clockIn(key)
        : attendanceApi.clockOut(key);
    },
    onSuccess: () => {
      intentKey.current = null;
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    },
  });

  const openPunch = current.data?.openPunch ?? null;
  const day = current.data?.day ?? null;
  const elapsed = openPunch
    ? Math.max(
        0,
        Math.round(
          DateTime.fromJSDate(now).diff(
            DateTime.fromISO(openPunch.occurredAt),
            'minutes',
          ).minutes,
        ),
      )
    : 0;

  return (
    <div className="border border-border p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-medium">Time clock</h2>
          <p className="mt-2 font-mono text-3xl tabular-nums tracking-tight">
            {DateTime.fromJSDate(now).toFormat('HH:mm:ss')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {DateTime.fromJSDate(now).toFormat('cccc, dd LLL yyyy')}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {canPunch ? (
            <Button
              onClick={() => punch.mutate(openPunch ? 'out' : 'in')}
              disabled={punch.isPending || current.isLoading}
            >
              {punch.isPending
                ? 'Saving…'
                : openPunch
                  ? 'Clock out'
                  : 'Clock in'}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Your role has no punch permission.
            </p>
          )}
          {openPunch ? (
            <p className="text-xs text-muted-foreground">
              Clocked in {formatTime(openPunch.occurredAt)} ·{' '}
              {formatMinutes(elapsed)}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Not clocked in</p>
          )}
        </div>
      </div>

      {punch.error && (
        <p
          className="mt-4 border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          role="alert"
        >
          {punch.error instanceof ApiError
            ? punch.error.message
            : 'Unable to record the punch. Please try again.'}
        </p>
      )}

      <div className="mt-6 border-t border-border pt-4">
        {current.isPending ? (
          <p className="text-xs text-muted-foreground">Loading today…</p>
        ) : day ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  day.status === 'present'
                    ? 'positive'
                    : day.status === 'late' || day.status === 'incomplete'
                      ? 'warning'
                      : day.status === 'absent'
                        ? 'negative'
                        : 'neutral'
                }
              >
                {attendanceStatusLabel(day.status)}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {day.shift.name} · {day.shift.startTime}–{day.shift.endTime}
                {day.shift.crossesMidnight ? ' (+1)' : ''} ·{' '}
                {day.shift.timezone}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <SummaryItem label="First in" value={formatTime(day.firstIn)} />
              <SummaryItem label="Last out" value={formatTime(day.lastOut)} />
              <SummaryItem
                label="Worked"
                value={formatMinutes(day.workedMinutes)}
              />
              <SummaryItem
                label="Late"
                value={formatMinutes(day.lateMinutes)}
              />
            </dl>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No attendance day yet. Clock in to start one.
          </p>
        )}
      </div>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono tabular-nums">{value}</dd>
    </div>
  );
}
