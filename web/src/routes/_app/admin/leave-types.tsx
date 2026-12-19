import { useState } from 'react';
import type { FormEvent } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { leaveApi } from '@/api/services/leave';
import type { LeaveType } from '@/api/types';
import { Badge } from '@/components/badge';
import { Field, Input } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app/admin/leave-types')({
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'leave-policy:manage')) {
      throw redirect({ to: '/' });
    }
  },
  component: LeaveTypesAdminPage,
});

function LeaveTypesAdminPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<LeaveType | 'new' | null>(null);
  const [grantYear, setGrantYear] = useState(() => new Date().getFullYear());

  const typesQuery = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: () => leaveApi.types({ limit: 100 }),
  });

  const save = useMutation({
    mutationFn: (vars: {
      id?: string;
      name: string;
      annualAllowance: number;
      isPaid: boolean;
      active: boolean;
    }) =>
      vars.id
        ? leaveApi.updateType(vars.id, {
            name: vars.name,
            annualAllowance: vars.annualAllowance,
            isPaid: vars.isPaid,
            active: vars.active,
          })
        : leaveApi.createType({
            name: vars.name,
            annualAllowance: vars.annualAllowance,
            isPaid: vars.isPaid,
            active: vars.active,
          }),
    onSuccess: () => {
      setForm(null);
      void queryClient.invalidateQueries({ queryKey: ['leave'] });
    },
  });

  const grant = useMutation({
    mutationFn: (year: number) => leaveApi.grantYearly(year),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['leave'] }),
  });

  const type = form === 'new' || form === null ? undefined : form;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    if (!name) return;
    save.mutate({
      id: type?.id,
      name,
      annualAllowance: Number(data.get('annualAllowance') ?? 0),
      isPaid: data.get('isPaid') === 'on',
      active: data.get('active') === 'on',
    });
  };

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Leave policy</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Leave types, annual allowances and yearly grants.
        </p>
      </div>

      <div className="border border-border p-4">
        <h2 className="text-sm font-medium">Yearly grants</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Adds each active leave type&apos;s annual allowance to every active
          employee for the year. Existing grants are skipped.
        </p>
        <div className="mt-3 flex items-end gap-2">
          <Field label="Year" htmlFor="grantYear" className="w-28">
            <Input
              id="grantYear"
              type="number"
              min={2000}
              max={2100}
              value={grantYear}
              onChange={(event) => setGrantYear(Number(event.target.value))}
            />
          </Field>
          <Button
            size="sm"
            disabled={grant.isPending}
            onClick={() => grant.mutate(grantYear)}
          >
            {grant.isPending ? 'Granting…' : 'Grant allowances'}
          </Button>
        </div>
        {grant.data && (
          <p className="mt-3 text-xs">
            Year {grant.data.year}: {grant.data.granted} granted,{' '}
            {grant.data.skipped} skipped.
          </p>
        )}
        {grant.error != null && (
          <p className="mt-3 text-xs text-destructive">
            {errorMessage(grant.error)}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Leave types</h2>
          <Button size="sm" onClick={() => setForm('new')}>
            New leave type
          </Button>
        </div>

        {form && (
          <FormPanel
            key={type?.id ?? 'new'}
            title={type ? `Edit ${type.name}` : 'New leave type'}
            onClose={() => setForm(null)}
          >
            <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="leaveTypeName">
                <Input
                  id="leaveTypeName"
                  name="name"
                  defaultValue={type?.name}
                  required
                />
              </Field>
              <Field
                label="Annual allowance"
                htmlFor="annualAllowance"
                hint="Days granted per year."
              >
                <Input
                  id="annualAllowance"
                  name="annualAllowance"
                  type="number"
                  min={0}
                  defaultValue={type?.annualAllowance ?? 0}
                />
              </Field>
              <div className="flex items-center gap-4 sm:col-span-2">
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    name="isPaid"
                    defaultChecked={type?.isPaid ?? true}
                  />
                  Paid
                </label>
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    name="active"
                    defaultChecked={type?.active ?? true}
                  />
                  Active
                </label>
              </div>

              {save.error != null && (
                <p className="text-xs text-destructive sm:col-span-2">
                  {errorMessage(save.error)}
                </p>
              )}
              <div className="sm:col-span-2">
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Saving…' : 'Save leave type'}
                </Button>
              </div>
            </form>
          </FormPanel>
        )}

        {typesQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading leave types…</p>
        ) : typesQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(typesQuery.error)}
          </p>
        ) : typesQuery.data.items.length === 0 ? (
          <p className="border border-border p-6 text-xs text-muted-foreground">
            No leave types yet.
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Annual allowance</Th>
                <Th>Paid</Th>
                <Th>Active</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {typesQuery.data.items.map((item) => (
                <tr key={item.id}>
                  <Td className="whitespace-nowrap">{item.name}</Td>
                  <Td className="font-mono tabular-nums">
                    {item.annualAllowance}
                  </Td>
                  <Td>
                    <Badge tone={item.isPaid ? 'positive' : 'neutral'}>
                      {item.isPaid ? 'paid' : 'unpaid'}
                    </Badge>
                  </Td>
                  <Td>
                    <Badge tone={item.active ? 'positive' : 'neutral'}>
                      {item.active ? 'active' : 'inactive'}
                    </Badge>
                  </Td>
                  <Td className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setForm(item)}
                    >
                      Edit
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </section>
  );
}
