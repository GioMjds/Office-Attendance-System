import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { leaveApi } from '@/api/services/leave';
import type { LeaveType } from '@/api/types';
import { Badge } from '@/components/badge';
import { Field, Input } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { hasPermission } from '@/lib/permissions';

const leaveTypeSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  annualAllowance: z.number().min(0, 'Must be zero or more days.'),
  isPaid: z.boolean(),
  active: z.boolean(),
});

type LeaveTypeFormValues = z.infer<typeof leaveTypeSchema>;

const grantYearSchema = z.object({
  year: z
    .number()
    .int('Enter a whole year.')
    .min(2000, 'Year must be 2000 or later.')
    .max(2100, 'Year must be 2100 or earlier.'),
});

type GrantYearValues = z.infer<typeof grantYearSchema>;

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

  const typesQuery = useQuery({
    queryKey: ['leave', 'types'],
    queryFn: () => leaveApi.types({ limit: 100 }),
  });

  const save = useMutation({
    mutationFn: (vars: LeaveTypeFormValues & { id?: string }) => {
      const input = {
        name: vars.name,
        annualAllowance: vars.annualAllowance,
        isPaid: vars.isPaid,
        active: vars.active,
      };
      return vars.id
        ? leaveApi.updateType(vars.id, input)
        : leaveApi.createType(input);
    },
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

  const grantYearForm = useForm<GrantYearValues>({
    resolver: zodResolver(grantYearSchema),
    defaultValues: { year: new Date().getFullYear() },
  });

  const type = form === 'new' || form === null ? undefined : form;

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
          <form
            onSubmit={grantYearForm.handleSubmit(({ year }) =>
              grant.mutate(year),
            )}
            className="flex items-end gap-2"
          >
            <Field
              label="Year"
              htmlFor="grantYear"
              className="w-28"
              error={grantYearForm.formState.errors.year?.message}
            >
              <Input
                id="grantYear"
                type="number"
                min={2000}
                max={2100}
                {...grantYearForm.register('year', { valueAsNumber: true })}
              />
            </Field>
            <Button type="submit" size="sm" disabled={grant.isPending}>
              {grant.isPending ? 'Granting…' : 'Grant allowances'}
            </Button>
          </form>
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
            <LeaveTypeForm type={type} save={save} />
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
                      {item.isPaid ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </Td>
                  <Td>
                    <Badge tone={item.active ? 'positive' : 'neutral'}>
                      {item.active ? 'Active' : 'Inactive'}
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

function LeaveTypeForm({
  type,
  save,
}: {
  type?: LeaveType;
  save: {
    mutate: (vars: LeaveTypeFormValues & { id?: string }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LeaveTypeFormValues>({
    resolver: zodResolver(leaveTypeSchema),
    defaultValues: {
      name: type?.name ?? '',
      annualAllowance: type?.annualAllowance ?? 0,
      isPaid: type?.isPaid ?? true,
      active: type?.active ?? true,
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({ id: type?.id, ...values }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor="leaveTypeName" error={errors.name?.message}>
        <Input id="leaveTypeName" {...register('name')} />
      </Field>
      <Field
        label="Annual allowance"
        htmlFor="annualAllowance"
        hint="Days granted per year."
        error={errors.annualAllowance?.message}
      >
        <Input
          id="annualAllowance"
          type="number"
          min={0}
          {...register('annualAllowance', { valueAsNumber: true })}
        />
      </Field>
      <div className="flex items-center gap-4 sm:col-span-2">
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" {...register('isPaid')} />
          Paid
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" {...register('active')} />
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
  );
}
