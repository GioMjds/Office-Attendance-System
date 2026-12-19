import { createFileRoute } from '@tanstack/react-router';
import { useAuth } from '@/auth/use-auth';
import { hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app/')({
  component: DashboardPage,
});

function DashboardPage() {
  const session = useAuth();
  const employee = session.employee;
  const canPunch = hasPermission(employee?.role, 'attendance:punch');

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Welcome back{employee ? `, ${employee.firstName}` : ''}.
        </p>
      </div>

      <div className="border border-border p-6">
        <h2 className="text-sm font-medium">Time clock</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {canPunch
            ? 'Clock-in card lands here next (GET /attendance/current + clock-in/out).'
            : 'Your role has no punch permission.'}
        </p>
      </div>
    </section>
  );
}
