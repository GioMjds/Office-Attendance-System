import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { departmentsApi } from '@/api/services/departments';
import { officesApi } from '@/api/services/offices';
import type { Department, Office } from '@/api/types';
import { Field, Input, Select } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { hasPermission } from '@/lib/permissions';

const officeSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  timezone: z.string().trim().min(1, 'Timezone is required.'),
});

type OfficeFormValues = z.infer<typeof officeSchema>;

const departmentSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  officeId: z.string().min(1, 'Select an office.'),
});

type DepartmentFormValues = z.infer<typeof departmentSchema>;

export const Route = createFileRoute('/_app/admin/offices')({
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'employees:manage')) {
      throw redirect({ to: '/' });
    }
  },
  component: OfficesAdminPage,
});

function OfficesAdminPage() {
  const queryClient = useQueryClient();
  const [officeForm, setOfficeForm] = useState<Office | 'new' | null>(null);
  const [departmentForm, setDepartmentForm] = useState<
    Department | 'new' | null
  >(null);
  const [departmentOfficeId, setDepartmentOfficeId] = useState<
    string | undefined
  >(undefined);

  const officesQuery = useQuery({
    queryKey: ['offices', 'all'],
    queryFn: () => officesApi.list({ limit: 100 }),
  });
  const departmentsQuery = useQuery({
    queryKey: ['departments', 'admin', departmentOfficeId],
    queryFn: () =>
      departmentsApi.list({ officeId: departmentOfficeId, limit: 100 }),
  });

  const saveOffice = useMutation({
    mutationFn: (vars: { id?: string; name: string; timezone: string }) =>
      vars.id
        ? officesApi.update(vars.id, {
            name: vars.name,
            timezone: vars.timezone,
          })
        : officesApi.create({ name: vars.name, timezone: vars.timezone }),
    onSuccess: () => {
      setOfficeForm(null);
      void queryClient.invalidateQueries({ queryKey: ['offices'] });
    },
  });

  const saveDepartment = useMutation({
    mutationFn: (vars: { id?: string; name: string; officeId: string }) =>
      vars.id
        ? departmentsApi.update(vars.id, {
            name: vars.name,
            officeId: vars.officeId,
          })
        : departmentsApi.create({ name: vars.name, officeId: vars.officeId }),
    onSuccess: () => {
      setDepartmentForm(null);
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
  });

  const officeName = (id: string) =>
    officesQuery.data?.items.find((office) => office.id === id)?.name ??
    id.slice(0, 8);

  return (
    <section className="flex flex-col gap-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Offices</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Offices set the timezone; departments group employees within one.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Offices</h2>
          <Button size="sm" onClick={() => setOfficeForm('new')}>
            New office
          </Button>
        </div>

        {officeForm && (
          <FormPanel
            key={officeForm === 'new' ? 'new' : officeForm.id}
            title={
              officeForm === 'new' ? 'New office' : `Edit ${officeForm.name}`
            }
            onClose={() => setOfficeForm(null)}
          >
            <OfficeForm office={officeForm} save={saveOffice} />
          </FormPanel>
        )}

        {officesQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading offices…</p>
        ) : officesQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(officesQuery.error)}
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Timezone</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {officesQuery.data.items.map((office) => (
                <tr key={office.id}>
                  <Td>{office.name}</Td>
                  <Td className="text-muted-foreground">{office.timezone}</Td>
                  <Td className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setOfficeForm(office)}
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

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Departments</h2>
          <div className="flex items-center gap-2">
            <Select
              aria-label="Filter departments by office"
              className="h-8 w-44"
              value={departmentOfficeId ?? ''}
              onChange={(event) =>
                setDepartmentOfficeId(event.target.value || undefined)
              }
            >
              <option value="">All offices</option>
              {officesQuery.data?.items.map((office) => (
                <option key={office.id} value={office.id}>
                  {office.name}
                </option>
              ))}
            </Select>
            <Button size="sm" onClick={() => setDepartmentForm('new')}>
              New department
            </Button>
          </div>
        </div>

        {departmentForm && (
          <FormPanel
            key={departmentForm === 'new' ? 'new' : departmentForm.id}
            title={
              departmentForm === 'new'
                ? 'New department'
                : `Edit ${departmentForm.name}`
            }
            onClose={() => setDepartmentForm(null)}
          >
            <DepartmentForm
              department={departmentForm}
              defaultOfficeId={departmentOfficeId}
              offices={officesQuery.data?.items ?? []}
              save={saveDepartment}
            />
          </FormPanel>
        )}

        {departmentsQuery.isPending ? (
          <p className="text-xs text-muted-foreground">Loading departments…</p>
        ) : departmentsQuery.isError ? (
          <p className="text-xs text-destructive">
            {errorMessage(departmentsQuery.error)}
          </p>
        ) : departmentsQuery.data.items.length === 0 ? (
          <p className="border border-border p-6 text-xs text-muted-foreground">
            No departments in this office.
          </p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Office</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {departmentsQuery.data.items.map((department) => (
                <tr key={department.id}>
                  <Td>{department.name}</Td>
                  <Td className="text-muted-foreground">
                    {officeName(department.officeId)}
                  </Td>
                  <Td className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setDepartmentForm(department)}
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

function OfficeForm({
  office,
  save,
}: {
  office: Office | 'new';
  save: {
    mutate: (vars: { id?: string; name: string; timezone: string }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OfficeFormValues>({
    resolver: zodResolver(officeSchema),
    defaultValues: {
      name: office === 'new' ? '' : office.name,
      timezone: office === 'new' ? '' : office.timezone,
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({
      id: office === 'new' ? undefined : office.id,
      ...values,
    }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor="officeName" error={errors.name?.message}>
        <Input id="officeName" {...register('name')} />
      </Field>
      <Field
        label="Timezone"
        htmlFor="officeTimezone"
        hint="IANA zone, e.g. Asia/Manila."
        error={errors.timezone?.message}
      >
        <Input
          id="officeTimezone"
          placeholder="Asia/Manila"
          {...register('timezone')}
        />
      </Field>
      {save.error != null && (
        <p className="text-xs text-destructive sm:col-span-2">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save office'}
        </Button>
      </div>
    </form>
  );
}

function DepartmentForm({
  department,
  defaultOfficeId,
  offices,
  save,
}: {
  department: Department | 'new';
  defaultOfficeId?: string;
  offices: Office[];
  save: {
    mutate: (vars: { id?: string; name: string; officeId: string }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentSchema),
    defaultValues: {
      name: department === 'new' ? '' : department.name,
      officeId:
        department === 'new' ? (defaultOfficeId ?? '') : department.officeId,
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({
      id: department === 'new' ? undefined : department.id,
      ...values,
    }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor="departmentName" error={errors.name?.message}>
        <Input id="departmentName" {...register('name')} />
      </Field>
      <Field
        label="Office"
        htmlFor="departmentOffice"
        error={errors.officeId?.message}
      >
        <Select id="departmentOffice" {...register('officeId')}>
          <option value="" disabled>
            Select an office
          </option>
          {offices.map((office) => (
            <option key={office.id} value={office.id}>
              {office.name}
            </option>
          ))}
        </Select>
      </Field>
      {save.error != null && (
        <p className="text-xs text-destructive sm:col-span-2">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save department'}
        </Button>
      </div>
    </form>
  );
}
