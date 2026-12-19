import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import z from 'zod';
import { attendanceApi } from '@/api/services/attendance';
import type { AdjustmentInput } from '@/api/services/attendance';
import { employeesApi } from '@/api/services/employees';
import { useAuth } from '@/auth/use-auth';
import { Field, Input, Select, Textarea } from '@/components/field';
import { AttendanceStatusBadge } from '@/components/status-badge';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import {
  formatDate,
  formatDateTime,
  formatMinutes,
  formatTime,
  todayIso,
} from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

const PAGE_SIZE = 20;

const searchSchema = z.object({
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  day: z.string().optional().catch(undefined),
});

export const Route = createFileRoute('/_app/attendance')({
  validateSearch: searchSchema,
  component: AttendancePage,
});

function AttendancePage() {
  const session = useAuth();
  const me = session.employee;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const canAdjust = hasPermission(me?.role, 'attendance:adjust');

  const daysQuery = useQuery({
    queryKey: [
      'attendance',
      'days',
      { from: search.from, to: search.to, page },
    ],
    queryFn: () =>
      attendanceApi.days({
        employeeId: me?.id,
        from: search.from,
        to: search.to,
        page,
        limit: PAGE_SIZE,
      }),
    enabled: Boolean(me),
  });

  const selectDay = (workDate: string | undefined) => {
    void navigate({ search: (prev) => ({ ...prev, day: workDate }) });
  };

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Attendance</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your days, punches and adjustments.
        </p>
      </div>

      <Filters
        from={search.from}
        to={search.to}
        onChange={(next) =>
          void navigate({
            search: {
              from: next.from,
              to: next.to,
              page: undefined,
              day: undefined,
            },
          })
        }
      />

      {daysQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading days…</p>
      ) : daysQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(daysQuery.error)}
        </p>
      ) : daysQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No attendance days for this range.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Status</Th>
              <Th>Shift</Th>
              <Th>In</Th>
              <Th>Out</Th>
              <Th>Worked</Th>
              <Th>Late</Th>
            </tr>
          </thead>
          <tbody>
            {daysQuery.data.items.map((day) => (
              <tr
                key={day.id}
                className={
                  search.day === day.workDate
                    ? 'bg-muted/50'
                    : 'hover:bg-muted/30'
                }
              >
                <Td>
                  <button
                    type="button"
                    className="underline-offset-2 hover:underline"
                    onClick={() => selectDay(day.workDate)}
                  >
                    {formatDate(day.workDate)}
                  </button>
                </Td>
                <Td>
                  <AttendanceStatusBadge status={day.status} />
                </Td>
                <Td className="text-muted-foreground">
                  {day.shift.name}
                  <span className="ml-1">
                    {day.shift.startTime}–{day.shift.endTime}
                  </span>
                </Td>
                <Td className="font-mono tabular-nums">
                  {formatTime(day.firstIn)}
                </Td>
                <Td className="font-mono tabular-nums">
                  {formatTime(day.lastOut)}
                </Td>
                <Td className="font-mono tabular-nums">
                  {formatMinutes(day.workedMinutes)}
                </Td>
                <Td className="font-mono tabular-nums">
                  {formatMinutes(day.lateMinutes)}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {daysQuery.data && daysQuery.data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Page {daysQuery.data.page} of {daysQuery.data.totalPages} ·{' '}
            {daysQuery.data.total} days
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() =>
                void navigate({
                  search: (prev) => ({ ...prev, page: page - 1 }),
                })
              }
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= daysQuery.data.totalPages}
              onClick={() =>
                void navigate({
                  search: (prev) => ({ ...prev, page: page + 1 }),
                })
              }
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {search.day && me && (
        <DayDetail
          employeeId={me.id}
          workDate={search.day}
          onClose={() => selectDay(undefined)}
        />
      )}

      {canAdjust && <AdjustmentPanel />}
    </section>
  );
}

function Filters({
  from,
  to,
  onChange,
}: {
  from?: string;
  to?: string;
  onChange: (next: { from?: string; to?: string }) => void;
}) {
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const raw = String(data.get(name) ?? '').trim();
      return raw || undefined;
    };
    onChange({ from: value('from'), to: value('to') });
  };

  return (
    <form
      key={`${from ?? ''}:${to ?? ''}`}
      onSubmit={onSubmit}
      className="flex flex-wrap items-end gap-3"
    >
      <Field label="From" htmlFor="from" className="w-40">
        <Input id="from" name="from" type="date" defaultValue={from} />
      </Field>
      <Field label="To" htmlFor="to" className="w-40">
        <Input id="to" name="to" type="date" defaultValue={to} />
      </Field>
      <Button type="submit" variant="outline" size="sm">
        Filter
      </Button>
      {(from || to) && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange({})}
        >
          Clear
        </Button>
      )}
    </form>
  );
}

function DayDetail({
  employeeId,
  workDate,
  onClose,
}: {
  employeeId: string;
  workDate: string;
  onClose: () => void;
}) {
  const dayQuery = useQuery({
    queryKey: ['attendance', 'day', employeeId, workDate],
    queryFn: () => attendanceApi.day(employeeId, workDate),
    retry: false,
  });
  const punchesQuery = useQuery({
    queryKey: ['attendance', 'punches', { employeeId, workDate }],
    queryFn: () => attendanceApi.punches({ employeeId, workDate, limit: 100 }),
  });
  const day = dayQuery.data;

  return (
    <div className="border border-border">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">{formatDate(workDate)}</h2>
          {day && <AttendanceStatusBadge status={day.status} />}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      {day && (
        <dl className="grid grid-cols-2 gap-3 border-b border-border px-4 py-3 text-xs sm:grid-cols-5">
          <DetailItem label="Shift">
            {day.shift.name} {day.shift.startTime}–{day.shift.endTime}
          </DetailItem>
          <DetailItem label="First in">{formatTime(day.firstIn)}</DetailItem>
          <DetailItem label="Last out">{formatTime(day.lastOut)}</DetailItem>
          <DetailItem label="Worked">
            {formatMinutes(day.workedMinutes)}
          </DetailItem>
          <DetailItem label="Late">{formatMinutes(day.lateMinutes)}</DetailItem>
        </dl>
      )}

      <div className="p-4">
        {punchesQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading punches…</p>
        ) : punchesQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(punchesQuery.error)}
          </p>
        ) : punchesQuery.data.items.length === 0 ? (
          <p className="text-xs text-muted-foreground">No punches yet.</p>
        ) : (
          <PunchList punches={punchesQuery.data.items} />
        )}
      </div>
    </div>
  );
}

function PunchList({
  punches,
}: {
  punches: Array<{
    id: string;
    type: 'in' | 'out';
    occurredAt: string;
    source: string;
    reason: string | null;
  }>;
}) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Type</Th>
          <Th>Time</Th>
          <Th>Source</Th>
          <Th>Reason</Th>
        </tr>
      </thead>
      <tbody>
        {punches.map((punch) => (
          <tr key={punch.id}>
            <Td>
              <span className="font-mono uppercase">{punch.type}</span>
            </Td>
            <Td className="font-mono tabular-nums">
              {formatDateTime(punch.occurredAt)}
            </Td>
            <Td className="text-muted-foreground">{punch.source}</Td>
            <Td className="text-muted-foreground">{punch.reason ?? '—'}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function DetailItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono tabular-nums">{children}</dd>
    </div>
  );
}

function AdjustmentPanel() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  // Stable per intent: retrying after a failure replays the same adjustment.
  const intentKey = useRef<string | null>(null);

  const employeesQuery = useQuery({
    queryKey: ['employees', 'active'],
    queryFn: () => employeesApi.list({ status: 'active', limit: 100 }),
    enabled: open,
  });

  const adjust = useMutation({
    mutationFn: (input: AdjustmentInput) => attendanceApi.adjust(input),
    onSuccess: () => {
      intentKey.current = null;
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const data = new FormData(event.currentTarget);
    const employeeId = String(data.get('employeeId') ?? '');
    const workDate = String(data.get('workDate') ?? '');
    const occurredLocal = String(data.get('occurredAt') ?? '');
    const reason = String(data.get('reason') ?? '').trim();
    const type = data.get('type') === 'out' ? 'out' : 'in';

    if (!employeeId || !workDate || !occurredLocal || !reason) {
      setFormError('All fields are required.');
      return;
    }
    const occurredAt = new Date(occurredLocal);
    if (Number.isNaN(occurredAt.getTime())) {
      setFormError('Enter a valid date and time.');
      return;
    }

    intentKey.current ??= crypto.randomUUID();
    adjust.mutate({
      employeeId,
      type,
      occurredAt: occurredAt.toISOString(),
      workDate,
      reason,
      idempotencyKey: intentKey.current,
    });
  };

  if (!open) {
    return (
      <div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Record adjustment
        </Button>
      </div>
    );
  }

  return (
    <div className="border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Record adjustment</h2>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <form
        key="adjustment"
        onSubmit={onSubmit}
        className="mt-4 grid gap-3 sm:grid-cols-2"
      >
        <Field label="Employee" htmlFor="employeeId" className="sm:col-span-2">
          <Select id="employeeId" name="employeeId" defaultValue="">
            <option value="" disabled>
              {employeesQuery.isPending
                ? 'Loading employees…'
                : 'Select an employee'}
            </option>
            {employeesQuery.data?.items.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.firstName} {employee.lastName} · {employee.employeeNo}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Type" htmlFor="type">
          <Select id="type" name="type" defaultValue="in">
            <option value="in">In</option>
            <option value="out">Out</option>
          </Select>
        </Field>
        <Field label="Work date" htmlFor="workDate">
          <Input
            id="workDate"
            name="workDate"
            type="date"
            defaultValue={todayIso()}
          />
        </Field>
        <Field label="Occurred at" htmlFor="occurredAt">
          <Input
            id="occurredAt"
            name="occurredAt"
            type="datetime-local"
            defaultValue={DateTime.now().toFormat("yyyy-LL-dd'T'HH:mm")}
          />
        </Field>
        <Field label="Reason" htmlFor="reason" className="sm:col-span-2">
          <Textarea id="reason" name="reason" maxLength={500} />
        </Field>

        {formError && (
          <p className="text-xs text-destructive sm:col-span-2">{formError}</p>
        )}
        {adjust.error && (
          <p className="text-xs text-destructive sm:col-span-2">
            {errorMessage(adjust.error)}
          </p>
        )}

        <div className="sm:col-span-2">
          <Button type="submit" disabled={adjust.isPending}>
            {adjust.isPending ? 'Recording…' : 'Record adjustment'}
          </Button>
        </div>
      </form>
    </div>
  );
}
