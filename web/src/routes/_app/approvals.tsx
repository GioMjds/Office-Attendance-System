import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { employeesApi } from '@/api/services/employees';
import { leaveApi } from '@/api/services/leave';
import type { LeaveRequest } from '@/api/types';
import { useAuth } from '@/auth/use-auth';
import { Input } from '@/components/field';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app/approvals')({
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'leave:approve')) {
      throw redirect({ to: '/' });
    }
  },
  component: ApprovalsPage,
});

function ApprovalsPage() {
  const session = useAuth();
  const me = session.employee;

  const requestsQuery = useQuery({
    queryKey: ['leave', 'requests', { status: 'pending', approvals: true }],
    queryFn: () => leaveApi.requests({ status: 'pending', limit: 50 }),
  });
  const employeesQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });
  const typesQuery = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: () => leaveApi.types({ limit: 100 }),
  });

  const employeeName = (id: string) => {
    const employee = employeesQuery.data?.items.find((item) => item.id === id);
    return employee
      ? `${employee.firstName} ${employee.lastName}`
      : id.slice(0, 8);
  };
  const typeName = (id: string) =>
    typesQuery.data?.items.find((type) => type.id === id)?.name ??
    id.slice(0, 8);

  const pending = (requestsQuery.data?.items ?? []).filter(
    (request) => request.employeeId !== me?.id,
  );

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Approvals</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pending leave requests for your team.
        </p>
      </div>

      {requestsQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading requests…</p>
      ) : requestsQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(requestsQuery.error)}
        </p>
      ) : pending.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          Nothing waiting for approval.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Employee</Th>
              <Th>Type</Th>
              <Th>Period</Th>
              <Th>Days</Th>
              <Th>Reason</Th>
              <Th>Requested</Th>
              <Th>Decision</Th>
            </tr>
          </thead>
          <tbody>
            {pending.map((request) => (
              <ApprovalRow
                key={request.id}
                request={request}
                employeeName={employeeName(request.employeeId)}
                typeName={typeName(request.leaveTypeId)}
              />
            ))}
          </tbody>
        </Table>
      )}
    </section>
  );
}

function ApprovalRow({
  request,
  employeeName,
  typeName,
}: {
  request: LeaveRequest;
  employeeName: string;
  typeName: string;
}) {
  const queryClient = useQueryClient();
  const { register, getValues } = useForm<{ note: string }>({
    defaultValues: { note: '' },
  });

  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') => {
      const note = getValues('note').trim();
      return leaveApi.decide(request.id, {
        decision,
        decisionNote: note || undefined,
      });
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['leave'] }),
  });

  return (
    <tr>
      <Td className="whitespace-nowrap">{employeeName}</Td>
      <Td>{typeName}</Td>
      <Td className="whitespace-nowrap">
        {formatDate(request.startDate)} – {formatDate(request.endDate)}
      </Td>
      <Td className="font-mono tabular-nums">{request.days}</Td>
      <Td className="max-w-56 text-muted-foreground">
        {request.reason ?? '—'}
      </Td>
      <Td className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(request.createdAt)}
      </Td>
      <Td>
        <div className="flex min-w-56 flex-col gap-1.5">
          <Input
            aria-label={`Decision note for ${employeeName}`}
            className="h-7"
            placeholder="Decision note (optional)"
            maxLength={500}
            {...register('note')}
          />
          <div className="flex gap-1">
            <Button
              size="xs"
              disabled={decide.isPending}
              onClick={() => decide.mutate('approve')}
            >
              Approve
            </Button>
            <Button
              size="xs"
              variant="destructive"
              disabled={decide.isPending}
              onClick={() => decide.mutate('reject')}
            >
              Reject
            </Button>
          </div>
          {decide.error && (
            <p className="text-xs text-destructive">
              {errorMessage(decide.error)}
            </p>
          )}
        </div>
      </Td>
    </tr>
  );
}
