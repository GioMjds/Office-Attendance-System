import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DateTime } from 'luxon';
import z from 'zod';
import { attendanceApi } from '@/api/services/attendance';
import type { AdjustmentInput } from '@/api/services/attendance';
import { PUNCH_TYPES } from '@/api/types';
import type { PunchSource, PunchType } from '@/api/types';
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
import { punchSourceLabel, punchTypeLabel } from '@/lib/labels';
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

const filtersSchema = z.object({
  from: z.string(),
  to: z.string(),
});

type FiltersValues = z.infer<typeof filtersSchema>;

function Filters({
  from,
  to,
  onChange,
}: {
  from?: string;
  to?: string;
  onChange: (next: { from?: string; to?: string }) => void;
}) {
  const { register, handleSubmit, reset } = useForm<FiltersValues>({
    resolver: zodResolver(filtersSchema),
    defaultValues: { from: from ?? '', to: to ?? '' },
  });

  // Keep the inputs in sync when the range changes via Clear/navigation.
  useEffect(() => {
    reset({ from: from ?? '', to: to ?? '' });
  }, [from, to, reset]);

  const onSubmit = handleSubmit(({ from: fromValue, to: toValue }) =>
    onChange({
      from: fromValue.trim() || undefined,
      to: toValue.trim() || undefined,
    }),
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <Field label="From" htmlFor="from" className="w-40">
        <Input id="from" type="date" {...register('from')} />
      </Field>
      <Field label="To" htmlFor="to" className="w-40">
        <Input id="to" type="date" {...register('to')} />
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
    type: PunchType;
    occurredAt: string;
    source: PunchSource;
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
            <Td>{punchTypeLabel(punch.type)}</Td>
            <Td className="font-mono tabular-nums">
              {formatDateTime(punch.occurredAt)}
            </Td>
            <Td className="text-muted-foreground">
              {punchSourceLabel(punch.source)}
            </Td>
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

const adjustmentSchema = z.object({
  employeeId: z.string().min(1, 'Select an employee.'),
  type: z.enum(['in', 'out']),
  workDate: z.string().min(1, 'Pick a work date.'),
  occurredAt: z
    .string()
    .min(1, 'Pick a date and time.')
    .refine(
      (value) => !Number.isNaN(new Date(value).getTime()),
      'Enter a valid date and time.',
    ),
  reason: z.string().trim().min(1, 'A reason is required.').max(500),
});

type AdjustmentValues = z.infer<typeof adjustmentSchema>;

function AdjustmentPanel() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  // Stable per intent: retrying after a failure replays the same adjustment.
  const intentKey = useRef<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AdjustmentValues>({
    resolver: zodResolver(adjustmentSchema),
    defaultValues: {
      employeeId: '',
      type: 'in',
      workDate: todayIso(),
      occurredAt: DateTime.now().toFormat("yyyy-LL-dd'T'HH:mm"),
      reason: '',
    },
  });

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

  const onSubmit = handleSubmit((values) => {
    intentKey.current ??= crypto.randomUUID();
    adjust.mutate({
      employeeId: values.employeeId,
      type: values.type,
      occurredAt: new Date(values.occurredAt).toISOString(),
      workDate: values.workDate,
      reason: values.reason,
      idempotencyKey: intentKey.current,
    });
  });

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
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field
          label="Employee"
          htmlFor="employeeId"
          className="sm:col-span-2"
          error={errors.employeeId?.message}
        >
          <Select id="employeeId" {...register('employeeId')}>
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
        <Field label="Type" htmlFor="type" error={errors.type?.message}>
          <Select id="type" {...register('type')}>
            {PUNCH_TYPES.map((type) => (
              <option key={type} value={type}>
                {punchTypeLabel(type)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Work date"
          htmlFor="workDate"
          error={errors.workDate?.message}
        >
          <Input id="workDate" type="date" {...register('workDate')} />
        </Field>
        <Field
          label="Occurred at"
          htmlFor="occurredAt"
          error={errors.occurredAt?.message}
        >
          <Input
            id="occurredAt"
            type="datetime-local"
            {...register('occurredAt')}
          />
        </Field>
        <Field
          label="Reason"
          htmlFor="reason"
          className="sm:col-span-2"
          error={errors.reason?.message}
        >
          <Textarea id="reason" maxLength={500} {...register('reason')} />
        </Field>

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
