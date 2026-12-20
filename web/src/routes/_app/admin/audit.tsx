import { Fragment, useEffect, useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { auditApi } from '@/api/services/audit';
import { employeesApi } from '@/api/services/employees';
import type { AuditLog } from '@/api/types';
import { Field, Input, Select } from '@/components/field';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { auditActionLabel, auditEntityLabel } from '@/lib/labels';
import { hasPermission } from '@/lib/permissions';

const PAGE_SIZE = 20;

/** Entity values written by the API's audit.record calls today. */
const ENTITIES = [
  'employee',
  'leave_request',
  'leave_type',
  'pay_period',
  'punch',
] as const;

/** Action values written by the API's audit.record calls today. */
const ACTIONS = [
  'employee.created',
  'employee.manager_changed',
  'employee.role_changed',
  'employee.status_changed',
  'leave.approved',
  'leave.cancelled',
  'leave.rejected',
  'leave_type.created',
  'leave_type.updated',
  'period.created',
  'period.exported',
  'period.locked',
  'period.unlocked',
  'punch.adjusted',
] as const;

const searchSchema = z.object({
  actorId: z.string().optional().catch(undefined),
  entity: z.string().optional().catch(undefined),
  action: z.string().optional().catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
});

const filterSchema = z.object({
  actorId: z.string(),
  entity: z.string(),
  action: z.string(),
  from: z.string(),
  to: z.string(),
});

type FilterValues = z.infer<typeof filterSchema>;

export const Route = createFileRoute('/_app/admin/audit')({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'audit:read')) {
      throw redirect({ to: '/' });
    }
  },
  component: AuditLogPage,
});

function AuditLogPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const logsQuery = useQuery({
    queryKey: [
      'audit',
      'logs',
      {
        actorId: search.actorId,
        entity: search.entity,
        action: search.action,
        from: search.from,
        to: search.to,
        page,
      },
    ],
    queryFn: () =>
      auditApi.logs({
        actorId: search.actorId,
        entity: search.entity,
        action: search.action,
        from: search.from,
        to: search.to,
        page,
        limit: PAGE_SIZE,
      }),
  });
  const employeesQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });

  const actorName = (actorId: string | null) => {
    if (!actorId) return 'System';
    const employee = employeesQuery.data?.items.find(
      (item) => item.id === actorId,
    );
    return employee
      ? `${employee.firstName} ${employee.lastName}`
      : actorId.slice(0, 8);
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const hasFilters = Boolean(
    search.actorId ||
    search.entity ||
    search.action ||
    search.from ||
    search.to,
  );

  const {
    register,
    handleSubmit,
    reset: resetFilters,
    formState: { errors },
  } = useForm<FilterValues>({
    resolver: zodResolver(filterSchema),
    defaultValues: {
      actorId: search.actorId ?? '',
      entity: search.entity ?? '',
      action: search.action ?? '',
      from: search.from ?? '',
      to: search.to ?? '',
    },
  });

  // Keep the controls in sync when the URL search changes (Clear, back/forward).
  useEffect(() => {
    resetFilters({
      actorId: search.actorId ?? '',
      entity: search.entity ?? '',
      action: search.action ?? '',
      from: search.from ?? '',
      to: search.to ?? '',
    });
  }, [search, resetFilters]);

  const onSubmitFilters = handleSubmit((values) => {
    void navigate({
      search: {
        actorId: values.actorId || undefined,
        entity: values.entity || undefined,
        action: values.action || undefined,
        from: values.from || undefined,
        to: values.to || undefined,
        page: undefined,
      },
    });
  });

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every recorded change to employees, leave, punches and pay periods,
          newest first.
        </p>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={onSubmitFilters}
      >
        <Field label="Actor" htmlFor="auditActor" className="w-52">
          <Select id="auditActor" {...register('actorId')}>
            <option value="">Anyone</option>
            {employeesQuery.data?.items.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.firstName} {employee.lastName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Entity" htmlFor="auditEntity" className="w-44">
          <Select id="auditEntity" {...register('entity')}>
            <option value="">All entities</option>
            {ENTITIES.map((entity) => (
              <option key={entity} value={entity}>
                {auditEntityLabel(entity)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Action"
          htmlFor="auditAction"
          className="w-52"
          error={errors.action?.message}
        >
          <Input
            id="auditAction"
            list="audit-actions"
            placeholder="e.g. leave.approved"
            {...register('action')}
          />
          <datalist id="audit-actions">
            {ACTIONS.map((action) => (
              <option key={action} value={action} />
            ))}
          </datalist>
        </Field>
        <Field label="From" htmlFor="auditFrom" className="w-40">
          <Input id="auditFrom" type="date" {...register('from')} />
        </Field>
        <Field label="To" htmlFor="auditTo" className="w-40">
          <Input id="auditTo" type="date" {...register('to')} />
        </Field>
        <Button type="submit" variant="outline" size="sm">
          Filter
        </Button>
        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              void navigate({
                search: {
                  actorId: undefined,
                  entity: undefined,
                  action: undefined,
                  from: undefined,
                  to: undefined,
                  page: undefined,
                },
              })
            }
          >
            Clear
          </Button>
        )}
      </form>

      {logsQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading audit logs…</p>
      ) : logsQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(logsQuery.error)}
        </p>
      ) : logsQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No audit entries match these filters.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>Actor</Th>
              <Th>Action</Th>
              <Th>Entity</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {logsQuery.data.items.map((log) => (
              <Fragment key={log.id}>
                <tr className="hover:bg-muted/30">
                  <Td className="whitespace-nowrap">
                    {formatDateTime(log.at)}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {actorName(log.actorId)}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {auditActionLabel(log.action)}
                  </Td>
                  <Td className="whitespace-nowrap text-muted-foreground">
                    {auditEntityLabel(log.entity)}{' '}
                    <span className="font-mono text-[11px]">
                      {log.entityId.slice(0, 8)}
                    </span>
                  </Td>
                  <Td className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => toggleExpanded(log.id)}
                    >
                      {expanded.has(log.id) ? 'Hide' : 'Details'}
                    </Button>
                  </Td>
                </tr>
                {expanded.has(log.id) && (
                  <tr>
                    <Td colSpan={5} className="bg-muted/30">
                      <AuditLogDetail log={log} actorName={actorName} />
                    </Td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </Table>
      )}

      {logsQuery.data && logsQuery.data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Page {logsQuery.data.page} of {logsQuery.data.totalPages} ·{' '}
            {logsQuery.data.total} entries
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
              disabled={page >= logsQuery.data.totalPages}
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
    </section>
  );
}

function AuditLogDetail({
  log,
  actorName,
}: {
  log: AuditLog;
  actorName: (actorId: string | null) => string;
}) {
  return (
    <div className="flex flex-col gap-3 py-1">
      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Actor</dt>
          <dd className="mt-0.5">
            {actorName(log.actorId)}
            {log.actorId && (
              <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                {log.actorId.slice(0, 8)}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Entity</dt>
          <dd className="mt-0.5">{auditEntityLabel(log.entity)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Entity ID</dt>
          <dd className="mt-0.5 font-mono break-all">{log.entityId}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">At</dt>
          <dd className="mt-0.5">{formatDateTime(log.at)}</dd>
        </div>
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <Snapshot label="Before" value={log.before} />
        <Snapshot label="After" value={log.after} />
      </div>
    </div>
  );
}

function Snapshot({
  label,
  value,
}: {
  label: string;
  value: AuditLog['before'];
}) {
  return (
    <div>
      <p className="text-xs font-medium">{label}</p>
      <pre className="mt-1 overflow-x-auto border border-border bg-background p-3 font-mono text-[11px]">
        {value ? JSON.stringify(value, null, 2) : '—'}
      </pre>
    </div>
  );
}
