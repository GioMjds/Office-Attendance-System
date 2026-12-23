import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { leaveApi } from '@/api/services/leave';
import type { LeaveType, Role } from '@/api/types';
import { LEAVE_STATUSES } from '@/api/types';
import { useAuth } from '@/auth/use-auth';
import { Field, Input, Select, Textarea } from '@/components/field';
import { LeaveStatusBadge } from '@/components/status-badge';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate, todayIso } from '@/lib/format';
import { leaveStatusLabel } from '@/lib/labels';
import { hasPermission } from '@/lib/permissions';

const PAGE_SIZE = 15;

const searchSchema = z.object({
  status: z.enum(LEAVE_STATUSES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute('/_app/leave')({
  validateSearch: searchSchema,
  component: LeavePage,
});

function LeavePage() {
  const session = useAuth();
  const me = session.employee;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const page = search.page ?? 1;
  const canRequest = hasPermission(me?.role, 'leave:request');
  const canCancel = hasPermission(me?.role, 'leave:cancel');

  const balanceQuery = useQuery({
    queryKey: ['leave', 'balance', me?.id],
    queryFn: () => leaveApi.balance(me!.id),
    enabled: Boolean(me),
  });
  const typesQuery = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: () => leaveApi.types({ limit: 100 }),
  });
  const requestsQuery = useQuery({
    queryKey: [
      'leave',
      'requests',
      { employeeId: me?.id, status: search.status, page },
    ],
    queryFn: () =>
      leaveApi.requests({
        employeeId: me?.id,
        status: search.status,
        page,
        limit: PAGE_SIZE,
      }),
    enabled: Boolean(me),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => leaveApi.cancel(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const typeName = (leaveTypeId: string) =>
    typesQuery.data?.items.find((type) => type.id === leaveTypeId)?.name ??
    leaveTypeId.slice(0, 8);

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Leave</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your balances and requests.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {balanceQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading balances…</p>
        ) : balanceQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(balanceQuery.error)}
          </p>
        ) : balanceQuery.data.balances.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No leave balances yet.
          </p>
        ) : (
          balanceQuery.data.balances.map((entry) => (
            <div key={entry.leaveTypeId} className="border border-border p-4">
              <p className="text-xs text-muted-foreground">
                {entry.leaveTypeName}
              </p>
              <p className="mt-1 font-mono text-2xl tabular-nums">
                {entry.balance}
                <span className="ml-1 text-xs text-muted-foreground">
                  days left
                </span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {entry.totalUsed} used · {entry.totalGranted} granted
              </p>
            </div>
          ))
        )}
      </div>

      {canRequest && me && (
        <RequestForm role={me.role} types={typesQuery.data?.items ?? []} />
      )}

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">My requests</h2>
          <Select
            aria-label="Filter by status"
            className="h-8 w-40"
            value={search.status ?? ''}
            onChange={(event) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  status: (event.target.value || undefined) as
                    (typeof LEAVE_STATUSES)[number] | undefined,
                  page: undefined,
                }),
              })
            }
          >
            <option value="">All statuses</option>
            {LEAVE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {leaveStatusLabel(status)}
              </option>
            ))}
          </Select>
        </div>

        {cancel.error && (
          <p className="text-xs text-destructive">
            {errorMessage(cancel.error)}
          </p>
        )}

        {requestsQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading requests…</p>
        ) : requestsQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(requestsQuery.error)}
          </p>
        ) : requestsQuery.data.items.length === 0 ? (
          <p className="border border-border p-6 text-xs text-muted-foreground">
            No leave requests.
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Type</Th>
                <Th>Period</Th>
                <Th>Days</Th>
                <Th>Status</Th>
                <Th>Reason</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {requestsQuery.data.items.map((request) => (
                <tr key={request.id}>
                  <Td>{typeName(request.leaveTypeId)}</Td>
                  <Td className="whitespace-nowrap">
                    {formatDate(request.startDate)} –{' '}
                    {formatDate(request.endDate)}
                  </Td>
                  <Td className="font-mono tabular-nums">{request.days}</Td>
                  <Td>
                    <LeaveStatusBadge status={request.status} />
                  </Td>
                  <Td className="max-w-64 text-muted-foreground">
                    {request.reason ?? '—'}
                    {request.decisionNote && (
                      <p className="mt-0.5 text-[11px]">
                        Decision: {request.decisionNote}
                      </p>
                    )}
                  </Td>
                  <Td className="text-right">
                    {canCancel &&
                      (request.status === 'pending' ||
                        request.status === 'approved') && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={
                            cancel.isPending && cancel.variables === request.id
                          }
                          onClick={() => cancel.mutate(request.id)}
                        >
                          Cancel
                        </Button>
                      )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        {requestsQuery.data && requestsQuery.data.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>
              Page {requestsQuery.data.page} of {requestsQuery.data.totalPages}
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
                disabled={page >= requestsQuery.data.totalPages}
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
      </div>
    </section>
  );
}

const requestFormSchema = (role: Role) =>
  z
    .object({
      leaveTypeId: z.string().min(1, 'Choose a leave type.'),
      startDate: z.string().min(1, 'Pick a start date.'),
      endDate: z.string().min(1, 'Pick an end date.'),
      reason: z.string().trim().max(500),
    })
    .superRefine((values, ctx) => {
      if (values.endDate < values.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'End date must be on or after the start date.',
        });
      }
      if (role === 'employee' && !values.reason) {
        ctx.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'A reason is required.',
        });
      }
    });

type RequestFormValues = z.infer<ReturnType<typeof requestFormSchema>>;

function RequestForm({ role, types }: { role: Role; types: LeaveType[] }) {
  const queryClient = useQueryClient();
  const today = todayIso();
  const {
    register,
    handleSubmit,
    resetField,
    watch,
    formState: { errors },
  } = useForm<RequestFormValues>({
    resolver: zodResolver(requestFormSchema(role)),
    defaultValues: {
      leaveTypeId: '',
      startDate: today,
      endDate: today,
      reason: '',
    },
  });
  const startDate = watch('startDate');
  const endDate = watch('endDate');

  const activeTypes = types.filter((type) => type.active);

  const create = useMutation({
    mutationFn: (values: RequestFormValues) =>
      leaveApi.createRequest({
        leaveTypeId: values.leaveTypeId,
        startDate: values.startDate,
        endDate: values.endDate,
        reason: values.reason || undefined,
      }),
    onSuccess: () => {
      resetField('reason');
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const onSubmit = handleSubmit((values) => create.mutate(values));

  return (
    <div className="border border-border p-4">
      <h2 className="text-sm font-medium">Request leave</h2>
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field
          label="Leave type"
          htmlFor="leaveTypeId"
          className="sm:col-span-2"
          error={errors.leaveTypeId?.message}
        >
          <Select id="leaveTypeId" {...register('leaveTypeId')}>
            <option value="" disabled>
              Select a leave type
            </option>
            {activeTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Start date"
          htmlFor="startDate"
          error={errors.startDate?.message}
        >
          <Input
            id="startDate"
            type="date"
            max={endDate || undefined}
            {...register('startDate')}
          />
        </Field>
        <Field
          label="End date"
          htmlFor="endDate"
          error={errors.endDate?.message}
        >
          <Input
            id="endDate"
            type="date"
            min={startDate || undefined}
            {...register('endDate')}
          />
        </Field>
        <Field
          label="Reason"
          htmlFor="reason"
          className="sm:col-span-2"
          error={errors.reason?.message}
          hint={
            role === 'employee'
              ? 'Required.'
              : 'Optional, but helps the approver.'
          }
        >
          <Textarea id="reason" maxLength={500} {...register('reason')} />
        </Field>

        {create.error && (
          <p className="text-xs text-destructive sm:col-span-2">
            {errorMessage(create.error)}
          </p>
        )}

        <div className="sm:col-span-2">
          <Button
            type="submit"
            disabled={create.isPending || activeTypes.length === 0}
          >
            {create.isPending ? 'Submitting…' : 'Submit request'}
          </Button>
        </div>
      </form>
    </div>
  );
}
