import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { departmentsApi } from '@/api/services/departments';
import { employeesApi } from '@/api/services/employees';
import type {
  CreateEmployeeInput,
  UpdateEmployeeInput,
} from '@/api/services/employees';
import { officesApi } from '@/api/services/offices';
import type { Employee } from '@/api/types';
import { ROLES } from '@/api/types';
import { Badge } from '@/components/badge';
import { Field, Input, Select } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { employeeStatusLabel, roleLabel } from '@/lib/labels';
import { hasPermission } from '@/lib/permissions';

const PAGE_SIZE = 20;

const searchSchema = z.object({
  status: z.enum(['active', 'inactive']).optional().catch(undefined),
  role: z.enum(ROLES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute('/_app/admin/employees')({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'employees:manage')) {
      throw redirect({ to: '/' });
    }
  },
  component: EmployeesAdminPage,
});

type Editing = Employee | 'new' | null;

type SaveVariables =
  | { kind: 'create'; input: CreateEmployeeInput }
  | { kind: 'update'; id: string; input: UpdateEmployeeInput };

const employeeFormSchema = (isEdit: boolean) =>
  z.object({
    email: z.email('Enter a valid email address.'),
    password: isEdit
      ? z.string().optional()
      : z.string().min(8, 'Password must be at least 8 characters.').max(128),
    employeeNo: z
      .string()
      .trim()
      .min(1, 'Employee number is required.')
      .max(32),
    role: z.enum(ROLES),
    firstName: z.string().trim().min(1, 'First name is required.'),
    lastName: z.string().trim().min(1, 'Last name is required.'),
    hireDate: z.string().min(1, 'Hire date is required.'),
    officeId: z.string().min(1, 'Select an office.'),
    departmentId: z.string(),
    managerId: z.string(),
  });

type EmployeeFormValues = z.infer<ReturnType<typeof employeeFormSchema>>;

function EmployeesAdminPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const page = search.page ?? 1;
  const [editing, setEditing] = useState<Editing>(null);

  const employeesQuery = useQuery({
    queryKey: [
      'employees',
      'admin',
      { status: search.status, role: search.role, page },
    ],
    queryFn: () =>
      employeesApi.list({
        status: search.status,
        role: search.role,
        page,
        limit: PAGE_SIZE,
      }),
  });
  const officesQuery = useQuery({
    queryKey: ['offices', 'all'],
    queryFn: () => officesApi.list({ limit: 100 }),
  });
  const departmentsQuery = useQuery({
    queryKey: ['departments', 'all'],
    queryFn: () => departmentsApi.list({ limit: 100 }),
  });
  const managersQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['employees'] });

  const save = useMutation({
    mutationFn: (vars: SaveVariables) =>
      vars.kind === 'create'
        ? employeesApi.create(vars.input)
        : employeesApi.update(vars.id, vars.input),
    onSuccess: () => {
      setEditing(null);
      invalidate();
    },
  });

  const toggle = useMutation({
    mutationFn: (employee: Employee) =>
      employee.status === 'active'
        ? employeesApi.deactivate(employee.id)
        : employeesApi.reactivate(employee.id),
    onSuccess: invalidate,
  });

  const officeName = (id: string) =>
    officesQuery.data?.items.find((office) => office.id === id)?.name ??
    id.slice(0, 8);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Employees</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage accounts, roles and assignments.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditing('new')}>
          New employee
        </Button>
      </div>

      {editing && (
        <EmployeeForm
          key={editing === 'new' ? 'new' : editing.id}
          employee={editing === 'new' ? undefined : editing}
          offices={officesQuery.data?.items ?? []}
          departments={departmentsQuery.data?.items ?? []}
          managers={managersQuery.data?.items ?? []}
          officeName={officeName}
          save={save}
          onCancel={() => setEditing(null)}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Filter by status"
          className="h-8 w-36"
          value={search.status ?? ''}
          onChange={(event) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                status: (event.target.value ||
                  undefined) as typeof search.status,
                page: undefined,
              }),
            })
          }
        >
          <option value="">All statuses</option>
          <option value="active">{employeeStatusLabel('active')}</option>
          <option value="inactive">{employeeStatusLabel('inactive')}</option>
        </Select>
        <Select
          aria-label="Filter by role"
          className="h-8 w-36"
          value={search.role ?? ''}
          onChange={(event) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                role: (event.target.value || undefined) as typeof search.role,
                page: undefined,
              }),
            })
          }
        >
          <option value="">All roles</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role)}
            </option>
          ))}
        </Select>
      </div>

      {toggle.error && (
        <p className="text-xs text-destructive">{errorMessage(toggle.error)}</p>
      )}

      {employeesQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading employees…</p>
      ) : employeesQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(employeesQuery.error)}
        </p>
      ) : employeesQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No employees match these filters.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>No.</Th>
              <Th>Name</Th>
              <Th>Email</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Office</Th>
              <Th>Hire date</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {employeesQuery.data.items.map((employee) => (
              <tr key={employee.id}>
                <Td className="font-mono">{employee.employeeNo}</Td>
                <Td className="whitespace-nowrap">
                  {employee.firstName} {employee.lastName}
                </Td>
                <Td className="text-muted-foreground">{employee.email}</Td>
                <Td>{roleLabel(employee.role)}</Td>
                <Td>
                  <Badge
                    tone={employee.status === 'active' ? 'positive' : 'neutral'}
                  >
                    {employeeStatusLabel(employee.status)}
                  </Badge>
                </Td>
                <Td className="whitespace-nowrap">
                  {officeName(employee.officeId)}
                </Td>
                <Td className="whitespace-nowrap">
                  {formatDate(employee.hireDate)}
                </Td>
                <Td className="text-right whitespace-nowrap">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setEditing(employee)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="xs"
                    variant={
                      employee.status === 'active' ? 'destructive' : 'outline'
                    }
                    disabled={
                      toggle.isPending && toggle.variables.id === employee.id
                    }
                    onClick={() => toggle.mutate(employee)}
                  >
                    {employee.status === 'active' ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {employeesQuery.data && employeesQuery.data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            Page {employeesQuery.data.page} of {employeesQuery.data.totalPages}{' '}
            · {employeesQuery.data.total} employees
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
              disabled={page >= employeesQuery.data.totalPages}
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

function EmployeeForm({
  employee,
  offices,
  departments,
  managers,
  officeName,
  save,
  onCancel,
}: {
  employee?: Employee;
  offices: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string; officeId: string }>;
  managers: Employee[];
  officeName: (id: string) => string;
  save: {
    mutate: (vars: SaveVariables) => void;
    isPending: boolean;
    error: unknown;
  };
  onCancel: () => void;
}) {
  const isEdit = Boolean(employee);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeFormSchema(isEdit)),
    defaultValues: {
      email: employee?.email ?? '',
      password: '',
      employeeNo: employee?.employeeNo ?? '',
      role: employee?.role ?? 'employee',
      firstName: employee?.firstName ?? '',
      lastName: employee?.lastName ?? '',
      hireDate: employee?.hireDate ?? '',
      officeId: employee?.officeId ?? '',
      departmentId: employee?.departmentId ?? '',
      managerId: employee?.managerId ?? '',
    },
  });

  const onSubmit = handleSubmit((values) => {
    const common = {
      employeeNo: values.employeeNo,
      firstName: values.firstName,
      lastName: values.lastName,
      role: values.role,
      hireDate: values.hireDate,
      officeId: values.officeId,
      email: values.email,
    };

    if (isEdit && employee) {
      save.mutate({
        kind: 'update',
        id: employee.id,
        input: {
          ...common,
          departmentId: values.departmentId || null,
          managerId: values.managerId || null,
        },
      });
      return;
    }

    save.mutate({
      kind: 'create',
      input: {
        ...common,
        password: values.password ?? '',
        departmentId: values.departmentId || undefined,
        managerId: values.managerId || null,
      },
    });
  });

  return (
    <FormPanel
      title={
        employee
          ? `Edit ${employee.firstName} ${employee.lastName}`
          : 'New employee'
      }
      onClose={onCancel}
    >
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" {...register('email')} />
        </Field>
        {!employee && (
          <Field
            label="Password"
            htmlFor="password"
            hint="At least 8 characters."
            error={errors.password?.message}
          >
            <Input
              id="password"
              type="password"
              maxLength={128}
              {...register('password')}
            />
          </Field>
        )}
        <Field
          label="Employee number"
          htmlFor="employeeNo"
          error={errors.employeeNo?.message}
        >
          <Input id="employeeNo" maxLength={32} {...register('employeeNo')} />
        </Field>
        <Field label="Role" htmlFor="role" error={errors.role?.message}>
          <Select id="role" {...register('role')}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="First name"
          htmlFor="firstName"
          error={errors.firstName?.message}
        >
          <Input id="firstName" {...register('firstName')} />
        </Field>
        <Field
          label="Last name"
          htmlFor="lastName"
          error={errors.lastName?.message}
        >
          <Input id="lastName" {...register('lastName')} />
        </Field>
        <Field
          label="Hire date"
          htmlFor="hireDate"
          error={errors.hireDate?.message}
        >
          <Input id="hireDate" type="date" {...register('hireDate')} />
        </Field>
        <Field
          label="Office"
          htmlFor="officeId"
          error={errors.officeId?.message}
        >
          <Select id="officeId" {...register('officeId')}>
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
        <Field label="Department" htmlFor="departmentId">
          <Select id="departmentId" {...register('departmentId')}>
            <option value="">No department</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name} · {officeName(department.officeId)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Manager" htmlFor="managerId">
          <Select id="managerId" {...register('managerId')}>
            <option value="">No manager</option>
            {managers
              .filter((manager) => manager.id !== employee?.id)
              .map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.firstName} {manager.lastName} ({manager.employeeNo})
                </option>
              ))}
          </Select>
        </Field>

        {save.error != null && (
          <p className="text-xs text-destructive sm:col-span-2">
            {errorMessage(save.error)}
          </p>
        )}

        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending
              ? 'Saving…'
              : employee
                ? 'Save changes'
                : 'Create employee'}
          </Button>
        </div>
      </form>
    </FormPanel>
  );
}
