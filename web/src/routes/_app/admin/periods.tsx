import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DateTime } from 'luxon';
import z from 'zod';
import { ApiError } from '@/api/client';
import { employeesApi } from '@/api/services/employees';
import { periodsApi } from '@/api/services/periods';
import type { PayPeriod, PeriodBlocker } from '@/api/types';
import { useAuth } from '@/auth/use-auth';
import { Field, Input } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { PeriodStatusBadge } from '@/components/status-badge';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime, formatMinutes } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

const PAGE_SIZE = 20;

const searchSchema = z.object({
  period: z.string().optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
});

const periodSchema = z.object({
  month: z
    .string()
    .min(1, 'Pick a month.')
    .refine((value) => DateTime.fromFormat(value, 'yyyy-MM').isValid, {
      message: 'Pick a valid month.',
    }),
});

type PeriodFormValues = z.infer<typeof periodSchema>;

export const Route = createFileRoute('/_app/admin/periods')({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'period:export')) {
      throw redirect({ to: '/' });
    }
  },
  component: PeriodsAdminPage,
});

function PeriodsAdminPage() {
  const session = useAuth();
  const me = session.employee;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const canLock = hasPermission(me?.role, 'period:lock');
  const canUnlock = hasPermission(me?.role, 'period:unlock');

  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const createForm = useForm<PeriodFormValues>({
    resolver: zodResolver(periodSchema),
    defaultValues: { month: DateTime.now().toFormat('yyyy-MM') },
  });

  const periodsQuery = useQuery({
    queryKey: ['periods', 'list', page],
    queryFn: () => periodsApi.list({ page, limit: PAGE_SIZE }),
  });
  const employeesQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });

  const employeeName = (id: string) => {
    const employee = employeesQuery.data?.items.find((item) => item.id === id);
    return employee
      ? `${employee.firstName} ${employee.lastName}`
      : id.slice(0, 8);
  };

  const create = useMutation({
    mutationFn: (input: { startDate: string; endDate: string }) =>
      periodsApi.create(input),
    onSuccess: () => {
      setCreating(false);
      createForm.reset();
      void navigate({ search: (prev) => ({ ...prev, page: 1 }) });
      void queryClient.invalidateQueries({ queryKey: ['periods'] });
    },
  });

  const onCreateSubmit = createForm.handleSubmit(({ month }) => {
    const parsed = DateTime.fromFormat(month, 'yyyy-MM');
    create.mutate({
      startDate: parsed.startOf('month').toISODate()!,
      endDate: parsed.endOf('month').toISODate()!,
    });
  });

  const selected = periodsQuery.data?.items.find(
    (period) => period.id === search.period,
  );

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Pay periods</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Calendar-month close: lock a period to freeze its attendance, leave
          and punches, then export it for payroll.
        </p>
      </div>

      {canLock && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Periods</h2>
            <Button size="sm" onClick={() => setCreating((value) => !value)}>
              New period
            </Button>
          </div>

          {creating && (
            <FormPanel
              title="New pay period"
              onClose={() => {
                setCreating(false);
                createForm.reset();
              }}
            >
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={onCreateSubmit}
              >
                <Field
                  label="Month"
                  htmlFor="periodMonth"
                  hint="Periods always span a full calendar month."
                  error={createForm.formState.errors.month?.message}
                >
                  <Input
                    id="periodMonth"
                    type="month"
                    {...createForm.register('month')}
                  />
                </Field>
                {create.error != null && (
                  <p className="text-xs text-destructive sm:col-span-2">
                    {errorMessage(create.error)}
                  </p>
                )}
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={create.isPending}>
                    {create.isPending ? 'Creating…' : 'Create period'}
                  </Button>
                </div>
              </form>
            </FormPanel>
          )}
        </div>
      )}

      {periodsQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading periods…</p>
      ) : periodsQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(periodsQuery.error)}
        </p>
      ) : periodsQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No pay periods yet.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Period</Th>
              <Th>Status</Th>
              <Th>Locked</Th>
              <Th>Exported</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {periodsQuery.data.items.map((period) => (
              <PeriodRow
                key={period.id}
                period={period}
                canLock={canLock}
                canUnlock={canUnlock}
                selected={search.period === period.id}
                onSelectSummary={() =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      period: prev.period === period.id ? undefined : period.id,
                    }),
                  })
                }
                employeeName={employeeName}
              />
            ))}
          </tbody>
        </Table>
      )}

      {periodsQuery.data && periodsQuery.data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Page {periodsQuery.data.page} of {periodsQuery.data.totalPages} ·{' '}
            {periodsQuery.data.total} periods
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
              disabled={page >= periodsQuery.data.totalPages}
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

      {selected && <PeriodSummaryPanel period={selected} />}

      {!canLock && (
        <p className="text-xs text-muted-foreground">
          Locked and exported periods are read-only. Locking, unlocking and
          creating periods need an HR account.
        </p>
      )}
    </section>
  );
}

function blockerText(
  blocker: PeriodBlocker,
  employeeName: (id: string) => string,
): string {
  const name = employeeName(blocker.employeeId);
  switch (blocker.type) {
    case 'incomplete_day':
      return `Incomplete day — ${name} on ${formatDate(blocker.workDate)}`;
    case 'open_session':
      return `Open session — ${name} clocked in on ${formatDate(blocker.workDate)} and never clocked out`;
    case 'pending_leave':
      return `Pending leave — ${name}, ${formatDate(blocker.startDate)} – ${formatDate(blocker.endDate)}`;
  }
}

function lockBlockers(error: unknown): PeriodBlocker[] | null {
  if (!(error instanceof ApiError) || error.code !== 'PERIOD_HAS_BLOCKERS') {
    return null;
  }
  const details = error.details as { blockers?: PeriodBlocker[] } | undefined;
  return details?.blockers ?? null;
}

function downloadCsv(period: PayPeriod, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `oas-${period.startDate}_${period.endDate}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function PeriodRow({
  period,
  canLock,
  canUnlock,
  selected,
  onSelectSummary,
  employeeName,
}: {
  period: PayPeriod;
  canLock: boolean;
  canUnlock: boolean;
  selected: boolean;
  onSelectSummary: () => void;
  employeeName: (id: string) => string;
}) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['periods'] });

  const lock = useMutation({
    mutationFn: () => periodsApi.lock(period.id),
    onSuccess: invalidate,
  });
  const unlock = useMutation({
    mutationFn: () => periodsApi.unlock(period.id),
    onSuccess: invalidate,
  });
  const exportCsv = useMutation({
    mutationFn: () => periodsApi.exportCsv(period.id),
    onSuccess: (csv) => {
      downloadCsv(period, csv);
      invalidate();
    },
  });

  const blockers = lockBlockers(lock.error);
  const actionError = lock.error ?? unlock.error ?? exportCsv.error;

  return (
    <tr className={selected ? 'bg-muted/50' : 'hover:bg-muted/30'}>
      <Td className="whitespace-nowrap">
        {formatDate(period.startDate)} – {formatDate(period.endDate)}
      </Td>
      <Td>
        <PeriodStatusBadge status={period.status} />
      </Td>
      <Td className="whitespace-nowrap text-muted-foreground">
        {period.lockedAt ? formatDateTime(period.lockedAt) : '—'}
      </Td>
      <Td className="whitespace-nowrap text-muted-foreground">
        {period.exportedAt ? formatDateTime(period.exportedAt) : '—'}
      </Td>
      <Td className="text-right">
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap justify-end gap-1">
            <Button size="xs" variant="ghost" onClick={onSelectSummary}>
              {selected ? 'Hide summary' : 'Summary'}
            </Button>
            {canLock && period.status === 'open' && (
              <Button
                size="xs"
                disabled={lock.isPending}
                onClick={() => lock.mutate()}
              >
                {lock.isPending ? 'Locking…' : 'Lock'}
              </Button>
            )}
            {canUnlock && period.status === 'locked' && (
              <Button
                size="xs"
                variant="outline"
                disabled={unlock.isPending}
                onClick={() => unlock.mutate()}
              >
                {unlock.isPending ? 'Unlocking…' : 'Unlock'}
              </Button>
            )}
            {period.status !== 'open' && (
              <Button
                size="xs"
                variant="outline"
                disabled={exportCsv.isPending}
                onClick={() => exportCsv.mutate()}
              >
                {exportCsv.isPending ? 'Exporting…' : 'Export CSV'}
              </Button>
            )}
          </div>
          {period.status === 'open' && (
            <p className="text-[11px] text-muted-foreground">
              Lock the period before it can be exported.
            </p>
          )}
          {blockers ? (
            <div className="max-w-80 text-left">
              <p className="text-xs text-destructive">
                Cannot lock — {blockers.length}{' '}
                {blockers.length === 1 ? 'blocker' : 'blockers'}:
              </p>
              <ul className="mt-1 list-disc pl-4 text-[11px] text-destructive">
                {blockers.map((blocker, index) => (
                  <li key={index}>{blockerText(blocker, employeeName)}</li>
                ))}
              </ul>
            </div>
          ) : (
            actionError != null && (
              <p className="text-xs text-destructive">
                {errorMessage(actionError)}
              </p>
            )
          )}
        </div>
      </Td>
    </tr>
  );
}

function PeriodSummaryPanel({ period }: { period: PayPeriod }) {
  const summaryQuery = useQuery({
    queryKey: ['periods', 'summary', period.id],
    queryFn: () => periodsApi.summary(period.id),
  });

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">
        Summary — {formatDate(period.startDate)} – {formatDate(period.endDate)}
      </h2>

      {summaryQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading summary…</p>
      ) : summaryQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(summaryQuery.error)}
        </p>
      ) : summaryQuery.data.rows.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No scheduled employees, attendance or approved leave in this period.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Employee</Th>
              <Th>Scheduled</Th>
              <Th>Present</Th>
              <Th>Late</Th>
              <Th>Absent</Th>
              {summaryQuery.data.leaveTypes.map((type) => (
                <Th key={type.id}>{type.name}</Th>
              ))}
              <Th>Worked</Th>
            </tr>
          </thead>
          <tbody>
            {summaryQuery.data.rows.map((row) => (
              <tr key={row.employeeId}>
                <Td className="whitespace-nowrap">
                  {row.employeeName}
                  <span className="ml-1 text-muted-foreground">
                    · {row.employeeNo}
                  </span>
                </Td>
                <Td className="font-mono tabular-nums">{row.scheduledDays}</Td>
                <Td className="font-mono tabular-nums">{row.present}</Td>
                <Td className="font-mono tabular-nums">{row.late}</Td>
                <Td className="font-mono tabular-nums">{row.absent}</Td>
                {summaryQuery.data.leaveTypes.map((type) => (
                  <Td key={type.id} className="font-mono tabular-nums">
                    {row.leaveDaysByType[type.id] ?? 0}
                  </Td>
                ))}
                <Td className="font-mono tabular-nums">
                  {formatMinutes(row.workedMinutes)}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
