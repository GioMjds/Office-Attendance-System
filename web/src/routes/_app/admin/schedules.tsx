import { useState } from 'react';
import type { FormEvent } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import z from 'zod';
import { employeesApi } from '@/api/services/employees';
import { officesApi } from '@/api/services/offices';
import { schedulesApi } from '@/api/services/schedules';
import type { CreateShiftTemplateInput } from '@/api/services/schedules';
import type { Holiday, ShiftAssignment, ShiftTemplate } from '@/api/types';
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

function formValue(data: FormData, name: string): string {
  return String(data.get(name) ?? '').trim();
}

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
  const [formError, setFormError] = useState<string | null>(null);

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

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const data = new FormData(event.currentTarget);
    const name = formValue(data, 'name');
    const startTime = formValue(data, 'startTime');
    const endTime = formValue(data, 'endTime');
    const workingDays = data.getAll('workingDays').map(Number);
    if (!name || !startTime || !endTime) {
      setFormError('Name, start and end time are required.');
      return;
    }
    if (workingDays.length === 0) {
      setFormError('Pick at least one working day.');
      return;
    }
    save.mutate({
      id: form === 'new' || form === null ? undefined : form.id,
      input: {
        name,
        startTime,
        endTime,
        crossesMidnight: data.get('crossesMidnight') === 'on',
        graceMinutes: Number(data.get('graceMinutes') ?? 0),
        breakMinutes: Number(data.get('breakMinutes') ?? 0),
        workingDays,
        active: data.get('active') === 'on',
      },
    });
  };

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
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="shiftName" className="sm:col-span-2">
              <Input
                id="shiftName"
                name="name"
                defaultValue={template?.name}
                required
              />
            </Field>
            <Field label="Start time" htmlFor="startTime">
              <Input
                id="startTime"
                name="startTime"
                type="time"
                defaultValue={template?.startTime.slice(0, 5) ?? '09:00'}
                required
              />
            </Field>
            <Field label="End time" htmlFor="endTime">
              <Input
                id="endTime"
                name="endTime"
                type="time"
                defaultValue={template?.endTime.slice(0, 5) ?? '18:00'}
                required
              />
            </Field>
            <Field label="Grace minutes" htmlFor="graceMinutes">
              <Input
                id="graceMinutes"
                name="graceMinutes"
                type="number"
                min={0}
                defaultValue={template?.graceMinutes ?? 0}
              />
            </Field>
            <Field label="Break minutes" htmlFor="breakMinutes">
              <Input
                id="breakMinutes"
                name="breakMinutes"
                type="number"
                min={0}
                defaultValue={template?.breakMinutes ?? 0}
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
                      name="workingDays"
                      value={day.value}
                      defaultChecked={
                        template
                          ? template.workingDays.includes(day.value)
                          : day.value <= 5
                      }
                    />
                    {day.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-4 sm:col-span-2">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  name="crossesMidnight"
                  defaultChecked={template?.crossesMidnight ?? false}
                />
                Crosses midnight
              </label>
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  name="active"
                  defaultChecked={template?.active ?? true}
                />
                Active
              </label>
            </div>

            {formError && (
              <p className="text-xs text-destructive sm:col-span-2">
                {formError}
              </p>
            )}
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
  const [formError, setFormError] = useState<string | null>(null);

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

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const data = new FormData(event.currentTarget);
    const employeeId = formValue(data, 'employeeId');
    const shiftTemplateId = formValue(data, 'shiftTemplateId');
    const effectiveFrom = formValue(data, 'effectiveFrom');
    const effectiveTo = formValue(data, 'effectiveTo') || null;
    if (!shiftTemplateId || !effectiveFrom || (!assignment && !employeeId)) {
      setFormError('Employee, shift and start date are required.');
      return;
    }
    if (effectiveTo && effectiveTo < effectiveFrom) {
      setFormError('End date must be on or after the start date.');
      return;
    }
    save.mutate({
      id: assignment?.id,
      employeeId,
      shiftTemplateId,
      effectiveFrom,
      effectiveTo,
    });
  };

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
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
            <Field label="Employee" htmlFor="assignmentEmployee">
              <Select
                id="assignmentEmployee"
                name="employeeId"
                defaultValue={assignment?.employeeId ?? ''}
                disabled={Boolean(assignment)}
                required
              >
                <option value="" disabled>
                  Select an employee
                </option>
                {employeesQuery.data?.items.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.firstName} {employee.lastName} ·{' '}
                    {employee.employeeNo}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Shift template" htmlFor="assignmentShift">
              <Select
                id="assignmentShift"
                name="shiftTemplateId"
                defaultValue={assignment?.shiftTemplateId ?? ''}
                required
              >
                <option value="" disabled>
                  Select a shift
                </option>
                {templatesQuery.data?.items.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Effective from" htmlFor="effectiveFrom">
              <Input
                id="effectiveFrom"
                name="effectiveFrom"
                type="date"
                defaultValue={assignment?.effectiveFrom ?? todayIso()}
                required
              />
            </Field>
            <Field
              label="Effective to"
              htmlFor="effectiveTo"
              hint="Leave empty for an open-ended assignment."
            >
              <Input
                id="effectiveTo"
                name="effectiveTo"
                type="date"
                defaultValue={assignment?.effectiveTo ?? ''}
              />
            </Field>

            {formError && (
              <p className="text-xs text-destructive sm:col-span-2">
                {formError}
              </p>
            )}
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
  const [formError, setFormError] = useState<string | null>(null);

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

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const data = new FormData(event.currentTarget);
    const officeId = formValue(data, 'officeId');
    const date = formValue(data, 'date');
    const name = formValue(data, 'name');
    if (!date || !name || (!holiday && !officeId)) {
      setFormError('Office, date and name are required.');
      return;
    }
    save.mutate({ id: holiday?.id, officeId, date, name });
  };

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
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
            <Field label="Office" htmlFor="holidayOffice">
              <Select
                id="holidayOffice"
                name="officeId"
                defaultValue={holiday?.officeId ?? ''}
                disabled={Boolean(holiday)}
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
            <Field label="Date" htmlFor="holidayDate">
              <Input
                id="holidayDate"
                name="date"
                type="date"
                defaultValue={holiday?.date ?? todayIso()}
                required
              />
            </Field>
            <Field label="Name" htmlFor="holidayName" className="sm:col-span-2">
              <Input
                id="holidayName"
                name="name"
                defaultValue={holiday?.name}
                required
              />
            </Field>

            {formError && (
              <p className="text-xs text-destructive sm:col-span-2">
                {formError}
              </p>
            )}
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
