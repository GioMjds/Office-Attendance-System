import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import z from 'zod';
import { employeesApi } from '@/api/services/employees';
import { officesApi } from '@/api/services/offices';
import { schedulesApi } from '@/api/services/schedules';
import type { CreateShiftTemplateInput } from '@/api/services/schedules';
import type {
  Employee,
  Holiday,
  Office,
  ShiftAssignment,
  ShiftTemplate,
} from '@/api/types';
import { Badge } from '@/components/badge';
import { Field, Input, Select } from '@/components/field';
import { FormPanel } from '@/components/form-panel';
import { Table, Td, Th } from '@/components/table';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDate, todayIso } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';

const WEEKDAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
] as const;

const TABS = [
  { value: 'shifts', label: 'Shift templates' },
  { value: 'assignments', label: 'Assignments' },
  { value: 'holidays', label: 'Holidays' },
] as const;

type Tab = (typeof TABS)[number]['value'];

const searchSchema = z.object({
  tab: z
    .enum(['shifts', 'assignments', 'holidays'])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute('/_app/admin/schedules')({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    const employee = context.auth.getSnapshot().employee;
    if (!employee || !hasPermission(employee.role, 'schedules:manage')) {
      throw redirect({ to: '/' });
    }
  },
  component: SchedulesAdminPage,
});

const shiftTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  startTime: z.string().min(1, 'Start time is required.'),
  endTime: z.string().min(1, 'End time is required.'),
  graceMinutes: z.number().int().min(0),
  breakMinutes: z.number().int().min(0),
  workingDays: z.array(z.string()).min(1, 'Pick at least one working day.'),
  crossesMidnight: z.boolean(),
  active: z.boolean(),
});

type ShiftTemplateValues = z.infer<typeof shiftTemplateSchema>;

const assignmentSchema = (isEdit: boolean) =>
  z
    .object({
      employeeId: z.string(),
      shiftTemplateId: z.string().min(1, 'Select a shift.'),
      effectiveFrom: z.string().min(1, 'Pick a start date.'),
      effectiveTo: z.string(),
    })
    .superRefine((values, ctx) => {
      if (!isEdit && !values.employeeId) {
        ctx.addIssue({
          code: 'custom',
          path: ['employeeId'],
          message: 'Select an employee.',
        });
      }
      if (values.effectiveTo && values.effectiveTo < values.effectiveFrom) {
        ctx.addIssue({
          code: 'custom',
          path: ['effectiveTo'],
          message: 'End date must be on or after the start date.',
        });
      }
    });

type AssignmentValues = z.infer<ReturnType<typeof assignmentSchema>>;

const holidaySchema = (isEdit: boolean) =>
  z
    .object({
      officeId: z.string(),
      date: z.string().min(1, 'Pick a date.'),
      name: z.string().trim().min(1, 'Name is required.'),
    })
    .superRefine((values, ctx) => {
      if (!isEdit && !values.officeId) {
        ctx.addIssue({
          code: 'custom',
          path: ['officeId'],
          message: 'Select an office.',
        });
      }
    });

type HolidayValues = z.infer<ReturnType<typeof holidaySchema>>;

function SchedulesAdminPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? 'shifts';

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Schedules</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Shift templates, employee assignments and holidays.
        </p>
      </div>

      <div className="flex gap-1 border-b border-border" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            onClick={() => void navigate({ search: { tab: item.value } })}
            className={
              tab === item.value
                ? '-mb-px border-b-2 border-foreground px-3 py-1.5 text-xs font-medium'
                : 'px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground'
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'shifts' && <ShiftsTab />}
      {tab === 'assignments' && <AssignmentsTab />}
      {tab === 'holidays' && <HolidaysTab />}
    </section>
  );
}

function ShiftsTab() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ShiftTemplate | 'new' | null>(null);

  const templatesQuery = useQuery({
    queryKey: ['schedules', 'shift-templates'],
    queryFn: () => schedulesApi.shiftTemplates({ limit: 100 }),
  });

  const save = useMutation({
    mutationFn: (vars: { id?: string; input: CreateShiftTemplateInput }) =>
      vars.id
        ? schedulesApi.updateShiftTemplate(vars.id, vars.input)
        : schedulesApi.createShiftTemplate(vars.input),
    onSuccess: () => {
      setForm(null);
      void queryClient.invalidateQueries({ queryKey: ['schedules'] });
    },
  });

  const template = form === 'new' || form === null ? undefined : form;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Shift templates</h2>
        <Button size="sm" onClick={() => setForm('new')}>
          New template
        </Button>
      </div>

      {form && (
        <FormPanel
          key={template?.id ?? 'new'}
          title={template ? `Edit ${template.name}` : 'New shift template'}
          onClose={() => setForm(null)}
        >
          <ShiftTemplateForm template={template} save={save} />
        </FormPanel>
      )}

      {templatesQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading templates…</p>
      ) : templatesQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(templatesQuery.error)}
        </p>
      ) : templatesQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No shift templates yet.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Time</Th>
              <Th>Working days</Th>
              <Th>Grace</Th>
              <Th>Break</Th>
              <Th>Active</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {templatesQuery.data.items.map((item) => (
              <tr key={item.id}>
                <Td className="whitespace-nowrap">{item.name}</Td>
                <Td className="whitespace-nowrap font-mono">
                  {item.startTime.slice(0, 5)}–{item.endTime.slice(0, 5)}
                  {item.crossesMidnight ? ' (+1)' : ''}
                </Td>
                <Td className="text-muted-foreground">
                  {WEEKDAYS.filter((day) =>
                    item.workingDays.includes(day.value),
                  )
                    .map((day) => day.label)
                    .join(', ')}
                </Td>
                <Td className="font-mono tabular-nums">{item.graceMinutes}m</Td>
                <Td className="font-mono tabular-nums">{item.breakMinutes}m</Td>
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
  );
}

function AssignmentsTab() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ShiftAssignment | 'new' | null>(null);

  const assignmentsQuery = useQuery({
    queryKey: ['schedules', 'assignments'],
    queryFn: () => schedulesApi.assignments({ limit: 100 }),
  });
  const templatesQuery = useQuery({
    queryKey: ['schedules', 'shift-templates'],
    queryFn: () => schedulesApi.shiftTemplates({ limit: 100 }),
  });
  const employeesQuery = useQuery({
    queryKey: ['employees', 'lookup'],
    queryFn: () => employeesApi.list({ limit: 100 }),
  });

  const save = useMutation({
    mutationFn: (vars: {
      id?: string;
      employeeId: string;
      shiftTemplateId: string;
      effectiveFrom: string;
      effectiveTo: string | null;
    }) =>
      vars.id
        ? schedulesApi.updateAssignment(vars.id, {
            shiftTemplateId: vars.shiftTemplateId,
            effectiveFrom: vars.effectiveFrom,
            effectiveTo: vars.effectiveTo,
          })
        : schedulesApi.createAssignment({
            employeeId: vars.employeeId,
            shiftTemplateId: vars.shiftTemplateId,
            effectiveFrom: vars.effectiveFrom,
            effectiveTo: vars.effectiveTo,
          }),
    onSuccess: () => {
      setForm(null);
      void queryClient.invalidateQueries({ queryKey: ['schedules'] });
    },
  });

  const assignment = form === 'new' || form === null ? undefined : form;

  const employeeName = (id: string) => {
    const employee = employeesQuery.data?.items.find((item) => item.id === id);
    return employee
      ? `${employee.firstName} ${employee.lastName}`
      : id.slice(0, 8);
  };
  const templateName = (id: string) =>
    templatesQuery.data?.items.find((item) => item.id === id)?.name ??
    id.slice(0, 8);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Assignments</h2>
        <Button size="sm" onClick={() => setForm('new')}>
          New assignment
        </Button>
      </div>

      {form && (
        <FormPanel
          key={assignment?.id ?? 'new'}
          title={assignment ? 'Edit assignment' : 'New assignment'}
          onClose={() => setForm(null)}
        >
          <AssignmentForm
            assignment={assignment}
            employees={employeesQuery.data?.items ?? []}
            templates={templatesQuery.data?.items ?? []}
            save={save}
          />
        </FormPanel>
      )}

      {assignmentsQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading assignments…</p>
      ) : assignmentsQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(assignmentsQuery.error)}
        </p>
      ) : assignmentsQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No assignments yet.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Employee</Th>
              <Th>Shift</Th>
              <Th>From</Th>
              <Th>To</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {assignmentsQuery.data.items.map((item) => (
              <tr key={item.id}>
                <Td className="whitespace-nowrap">
                  {employeeName(item.employeeId)}
                </Td>
                <Td>{templateName(item.shiftTemplateId)}</Td>
                <Td className="whitespace-nowrap">
                  {formatDate(item.effectiveFrom)}
                </Td>
                <Td className="whitespace-nowrap">
                  {item.effectiveTo ? formatDate(item.effectiveTo) : '—'}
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
  );
}

function HolidaysTab() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Holiday | 'new' | null>(null);

  const holidaysQuery = useQuery({
    queryKey: ['schedules', 'holidays'],
    queryFn: () => schedulesApi.holidays({ limit: 100 }),
  });
  const officesQuery = useQuery({
    queryKey: ['offices', 'all'],
    queryFn: () => officesApi.list({ limit: 100 }),
  });

  const save = useMutation({
    mutationFn: (vars: {
      id?: string;
      officeId: string;
      date: string;
      name: string;
    }) =>
      vars.id
        ? schedulesApi.updateHoliday(vars.id, {
            date: vars.date,
            name: vars.name,
          })
        : schedulesApi.createHoliday({
            officeId: vars.officeId,
            date: vars.date,
            name: vars.name,
          }),
    onSuccess: () => {
      setForm(null);
      void queryClient.invalidateQueries({ queryKey: ['schedules'] });
    },
  });

  const holiday = form === 'new' || form === null ? undefined : form;

  const officeName = (id: string) =>
    officesQuery.data?.items.find((office) => office.id === id)?.name ??
    id.slice(0, 8);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Holidays</h2>
        <Button size="sm" onClick={() => setForm('new')}>
          New holiday
        </Button>
      </div>

      {form && (
        <FormPanel
          key={holiday?.id ?? 'new'}
          title={holiday ? `Edit ${holiday.name}` : 'New holiday'}
          onClose={() => setForm(null)}
        >
          <HolidayForm
            holiday={holiday}
            offices={officesQuery.data?.items ?? []}
            save={save}
          />
        </FormPanel>
      )}

      {holidaysQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading holidays…</p>
      ) : holidaysQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(holidaysQuery.error)}
        </p>
      ) : holidaysQuery.data.items.length === 0 ? (
        <p className="border border-border p-6 text-xs text-muted-foreground">
          No holidays yet.
        </p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Office</Th>
              <Th>Date</Th>
              <Th>Name</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {holidaysQuery.data.items.map((item) => (
              <tr key={item.id}>
                <Td className="whitespace-nowrap">
                  {officeName(item.officeId)}
                </Td>
                <Td className="whitespace-nowrap">{formatDate(item.date)}</Td>
                <Td>{item.name}</Td>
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
  );
}

function ShiftTemplateForm({
  template,
  save,
}: {
  template?: ShiftTemplate;
  save: {
    mutate: (vars: { id?: string; input: CreateShiftTemplateInput }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ShiftTemplateValues>({
    resolver: zodResolver(shiftTemplateSchema),
    defaultValues: {
      name: template?.name ?? '',
      startTime: template?.startTime.slice(0, 5) ?? '09:00',
      endTime: template?.endTime.slice(0, 5) ?? '18:00',
      graceMinutes: template?.graceMinutes ?? 0,
      breakMinutes: template?.breakMinutes ?? 0,
      workingDays: template?.workingDays.map(String) ?? [
        '1',
        '2',
        '3',
        '4',
        '5',
      ],
      crossesMidnight: template?.crossesMidnight ?? false,
      active: template?.active ?? true,
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({
      id: template?.id,
      input: { ...values, workingDays: values.workingDays.map(Number) },
    }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Name"
        htmlFor="shiftName"
        className="sm:col-span-2"
        error={errors.name?.message}
      >
        <Input id="shiftName" {...register('name')} />
      </Field>
      <Field
        label="Start time"
        htmlFor="startTime"
        error={errors.startTime?.message}
      >
        <Input id="startTime" type="time" {...register('startTime')} />
      </Field>
      <Field label="End time" htmlFor="endTime" error={errors.endTime?.message}>
        <Input id="endTime" type="time" {...register('endTime')} />
      </Field>
      <Field
        label="Grace minutes"
        htmlFor="graceMinutes"
        error={errors.graceMinutes?.message}
      >
        <Input
          id="graceMinutes"
          type="number"
          min={0}
          {...register('graceMinutes', { valueAsNumber: true })}
        />
      </Field>
      <Field
        label="Break minutes"
        htmlFor="breakMinutes"
        error={errors.breakMinutes?.message}
      >
        <Input
          id="breakMinutes"
          type="number"
          min={0}
          {...register('breakMinutes', { valueAsNumber: true })}
        />
      </Field>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <span className="text-xs font-medium">Working days</span>
        <div className="flex flex-wrap gap-3">
          {WEEKDAYS.map((day) => (
            <label
              key={day.value}
              className="flex items-center gap-1.5 text-xs"
            >
              <input
                type="checkbox"
                value={day.value}
                {...register('workingDays')}
              />
              {day.label}
            </label>
          ))}
        </div>
        {errors.workingDays?.message && (
          <p className="text-xs text-destructive">
            {errors.workingDays.message}
          </p>
        )}
      </div>
      <div className="flex items-center gap-4 sm:col-span-2">
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" {...register('crossesMidnight')} />
          Crosses midnight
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
          {save.isPending ? 'Saving…' : 'Save template'}
        </Button>
      </div>
    </form>
  );
}

function AssignmentForm({
  assignment,
  employees,
  templates,
  save,
}: {
  assignment?: ShiftAssignment;
  employees: Employee[];
  templates: ShiftTemplate[];
  save: {
    mutate: (vars: {
      id?: string;
      employeeId: string;
      shiftTemplateId: string;
      effectiveFrom: string;
      effectiveTo: string | null;
    }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const isEdit = Boolean(assignment);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AssignmentValues>({
    resolver: zodResolver(assignmentSchema(isEdit)),
    defaultValues: {
      employeeId: assignment?.employeeId ?? '',
      shiftTemplateId: assignment?.shiftTemplateId ?? '',
      effectiveFrom: assignment?.effectiveFrom ?? todayIso(),
      effectiveTo: assignment?.effectiveTo ?? '',
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({
      id: assignment?.id,
      employeeId: values.employeeId,
      shiftTemplateId: values.shiftTemplateId,
      effectiveFrom: values.effectiveFrom,
      effectiveTo: values.effectiveTo || null,
    }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Employee"
        htmlFor="assignmentEmployee"
        error={errors.employeeId?.message}
      >
        <Select
          id="assignmentEmployee"
          disabled={isEdit}
          {...register('employeeId')}
        >
          <option value="" disabled>
            Select an employee
          </option>
          {employees.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.firstName} {employee.lastName} · {employee.employeeNo}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Shift template"
        htmlFor="assignmentShift"
        error={errors.shiftTemplateId?.message}
      >
        <Select id="assignmentShift" {...register('shiftTemplateId')}>
          <option value="" disabled>
            Select a shift
          </option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Effective from"
        htmlFor="effectiveFrom"
        error={errors.effectiveFrom?.message}
      >
        <Input id="effectiveFrom" type="date" {...register('effectiveFrom')} />
      </Field>
      <Field
        label="Effective to"
        htmlFor="effectiveTo"
        hint="Leave empty for an open-ended assignment."
        error={errors.effectiveTo?.message}
      >
        <Input id="effectiveTo" type="date" {...register('effectiveTo')} />
      </Field>

      {save.error != null && (
        <p className="text-xs text-destructive sm:col-span-2">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save assignment'}
        </Button>
      </div>
    </form>
  );
}

function HolidayForm({
  holiday,
  offices,
  save,
}: {
  holiday?: Holiday;
  offices: Office[];
  save: {
    mutate: (vars: {
      id?: string;
      officeId: string;
      date: string;
      name: string;
    }) => void;
    isPending: boolean;
    error: unknown;
  };
}) {
  const isEdit = Boolean(holiday);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<HolidayValues>({
    resolver: zodResolver(holidaySchema(isEdit)),
    defaultValues: {
      officeId: holiday?.officeId ?? '',
      date: holiday?.date ?? todayIso(),
      name: holiday?.name ?? '',
    },
  });

  const onSubmit = handleSubmit((values) =>
    save.mutate({ id: holiday?.id, ...values }),
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Office"
        htmlFor="holidayOffice"
        error={errors.officeId?.message}
      >
        <Select id="holidayOffice" disabled={isEdit} {...register('officeId')}>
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
      <Field label="Date" htmlFor="holidayDate" error={errors.date?.message}>
        <Input id="holidayDate" type="date" {...register('date')} />
      </Field>
      <Field
        label="Name"
        htmlFor="holidayName"
        className="sm:col-span-2"
        error={errors.name?.message}
      >
        <Input id="holidayName" {...register('name')} />
      </Field>

      {save.error != null && (
        <p className="text-xs text-destructive sm:col-span-2">
          {errorMessage(save.error)}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save holiday'}
        </Button>
      </div>
    </form>
  );
}
