import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { correctionsApi } from '@/api/services/corrections';
import { employeesApi } from '@/api/services/employees';
import { leaveApi } from '@/api/services/leave';
import type { CorrectionRequest, LeaveRequest } from '@/api/types';
import { useAuth } from '@/auth/use-auth';
import { Input } from '@/components/field';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { hasAnyPermission, hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app/approvals')({
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (
      !employee ||
      !hasAnyPermission(employee.role, ['leave:approve', 'correction:approve'])
    ) {
      throw redirect({ to: '/' });
    }
  },
  component: ApprovalsPage,
});

function ApprovalsPage() {
  const session = useAuth();
  const me = session.employee;
  const canApproveLeave = hasPermission(me?.role, 'leave:approve');
  const canApproveCorrections = hasPermission(me?.role, 'correction:approve');

  const requestsQuery = useQuery({
    queryKey: ['leave', 'requests', { status: 'pending', approvals: true }],
    queryFn: () => leaveApi.requests({ status: 'pending', limit: 50 }),
    enabled: canApproveLeave,
  });
  const correctionsQuery = useQuery({
    queryKey: [
      'corrections',
      'requests',
      { status: 'pending', approvals: true },
    ],
    queryFn: () => correctionsApi.requests({ status: 'pending', limit: 50 }),
    enabled: canApproveCorrections,
  });
  const employeesQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });
  const typesQuery = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: () => leaveApi.types({ limit: 100 }),
    enabled: canApproveLeave,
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

  const pendingLeave = (requestsQuery.data?.items ?? []).filter(
    (request) => request.employeeId !== me?.id,
  );
  const pendingCorrections = (correctionsQuery.data?.items ?? []).filter(
    (request) => request.employeeId !== me?.id,
  );

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Approvals</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Requests waiting for your decision.
        </p>
      </div>

      {canApproveLeave && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Leave requests</h2>
          {requestsQuery.isPending ? (
            <p className="text-xs text-muted-foreground">Loading requests…</p>
          ) : requestsQuery.isError ? (
            <p className="text-xs text-destructive">
              {errorMessage(requestsQuery.error)}
            </p>
          ) : pendingLeave.length === 0 ? (
            <p className="border border-border p-6 text-xs text-muted-foreground">
              No pending leave requests.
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
                {pendingLeave.map((request) => (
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
        </div>
      )}

      {canApproveCorrections && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Correction requests</h2>
          {correctionsQuery.isPending ? (
            <p className="text-xs text-muted-foreground">Loading requests…</p>
          ) : correctionsQuery.isError ? (
            <p className="text-xs text-destructive">
              {errorMessage(correctionsQuery.error)}
            </p>
          ) : pendingCorrections.length === 0 ? (
            <p className="border border-border p-6 text-xs text-muted-foreground">
              No pending correction requests.
            </p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th>Work date</Th>
                  <Th>Proposed in</Th>
                  <Th>Proposed out</Th>
                  <Th>Reason</Th>
                  <Th>Requested</Th>
                  <Th>Decision</Th>
                </tr>
              </thead>
              <tbody>
                {pendingCorrections.map((request) => (
                  <CorrectionApprovalRow
                    key={request.id}
                    request={request}
                    employeeName={employeeName(request.employeeId)}
                  />
                ))}
              </tbody>
            </Table>
          )}
        </div>
      )}
    </section>
  );
}

function DecisionControls({
  name,
  pending,
  error,
  onDecide,
}: {
  name: string;
  pending: boolean;
  error: unknown;
  onDecide: (decision: 'approve' | 'reject', note: string) => void;
}) {
  const [note, setNote] = useState('');

  return (
    <div className="flex min-w-56 flex-col gap-1.5">
      <Input
        aria-label={`Decision note for ${name}`}
        className="h-7"
        placeholder="Decision note (optional)"
        maxLength={500}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="flex gap-1">
        <Button
          size="xs"
          disabled={pending}
          onClick={() => onDecide('approve', note.trim())}
        >
          Approve
        </Button>
        <Button
          size="xs"
          variant="destructive"
          disabled={pending}
          onClick={() => onDecide('reject', note.trim())}
        >
          Reject
        </Button>
      </div>
      {error != null && (
        <p className="text-xs text-destructive">{errorMessage(error)}</p>
      )}
    </div>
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

  const decide = useMutation({
    mutationFn: ({
      decision,
      note,
    }: {
      decision: 'approve' | 'reject';
      note: string;
    }) =>
      leaveApi.decide(request.id, {
        decision,
        decisionNote: note || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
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
        <DecisionControls
          name={employeeName}
          pending={decide.isPending}
          error={decide.error}
          onDecide={(decision, note) => decide.mutate({ decision, note })}
        />
      </Td>
    </tr>
  );
}

function CorrectionApprovalRow({
  request,
  employeeName,
}: {
  request: CorrectionRequest;
  employeeName: string;
}) {
  const queryClient = useQueryClient();

  const decide = useMutation({
    mutationFn: ({
      decision,
      note,
    }: {
      decision: 'approve' | 'reject';
      note: string;
    }) =>
      correctionsApi.decide(request.id, {
        decision,
        decisionNote: note || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['corrections'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  return (
    <tr>
      <Td className="whitespace-nowrap">{employeeName}</Td>
      <Td className="whitespace-nowrap">{formatDate(request.workDate)}</Td>
      <Td className="whitespace-nowrap font-mono tabular-nums">
        {formatDateTime(request.proposedIn)}
      </Td>
      <Td className="whitespace-nowrap font-mono tabular-nums">
        {formatDateTime(request.proposedOut)}
      </Td>
      <Td className="max-w-56 text-muted-foreground">{request.reason}</Td>
      <Td className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(request.createdAt)}
      </Td>
      <Td>
        <DecisionControls
          name={employeeName}
          pending={decide.isPending}
          error={decide.error}
          onDecide={(decision, note) => decide.mutate({ decision, note })}
        />
      </Td>
    </tr>
  );
}
