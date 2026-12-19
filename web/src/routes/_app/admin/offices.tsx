import { useState } from 'react';
import type { FormEvent } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { departmentsApi } from '@/api/services/departments';
import { officesApi } from '@/api/services/offices';
import type { Department, Office } from '@/api/types';
import { Field, Input, Select } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { hasPermission } from '@/lib/permissions';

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
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = String(data.get('name') ?? '').trim();
                const timezone = String(data.get('timezone') ?? '').trim();
                if (!name || !timezone) return;
                saveOffice.mutate({
                  id: officeForm === 'new' ? undefined : officeForm.id,
                  name,
                  timezone,
                });
              }}
            >
              <Field label="Name" htmlFor="officeName">
                <Input
                  id="officeName"
                  name="name"
                  defaultValue={officeForm === 'new' ? '' : officeForm.name}
                  required
                />
              </Field>
              <Field
                label="Timezone"
                htmlFor="officeTimezone"
                hint="IANA zone, e.g. Asia/Manila."
              >
                <Input
                  id="officeTimezone"
                  name="timezone"
                  defaultValue={officeForm === 'new' ? '' : officeForm.timezone}
                  placeholder="Asia/Manila"
                  required
                />
              </Field>
              {saveOffice.error != null && (
                <p className="text-xs text-destructive sm:col-span-2">
                  {errorMessage(saveOffice.error)}
                </p>
              )}
              <div className="sm:col-span-2">
                <Button type="submit" disabled={saveOffice.isPending}>
                  {saveOffice.isPending ? 'Saving…' : 'Save office'}
                </Button>
              </div>
            </form>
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
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const name = String(data.get('name') ?? '').trim();
                const officeId = String(data.get('officeId') ?? '');
                if (!name || !officeId) return;
                saveDepartment.mutate({
                  id: departmentForm === 'new' ? undefined : departmentForm.id,
                  name,
                  officeId,
                });
              }}
            >
              <Field label="Name" htmlFor="departmentName">
                <Input
                  id="departmentName"
                  name="name"
                  defaultValue={
                    departmentForm === 'new' ? '' : departmentForm.name
                  }
                  required
                />
              </Field>
              <Field label="Office" htmlFor="departmentOffice">
                <Select
                  id="departmentOffice"
                  name="officeId"
                  defaultValue={
                    departmentForm === 'new'
                      ? (departmentOfficeId ?? '')
                      : departmentForm.officeId
                  }
                  required
                >
                  <option value="" disabled>
                    Select an office
                  </option>
                  {officesQuery.data?.items.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {saveDepartment.error != null && (
                <p className="text-xs text-destructive sm:col-span-2">
                  {errorMessage(saveDepartment.error)}
                </p>
              )}
              <div className="sm:col-span-2">
                <Button type="submit" disabled={saveDepartment.isPending}>
                  {saveDepartment.isPending ? 'Saving…' : 'Save department'}
                </Button>
              </div>
            </form>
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
