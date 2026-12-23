import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell } from '@phosphor-icons/react';
import type { Permission } from '@/api/types';
import { notificationsApi } from '@/api/services/notifications';
import { useAuth } from '@/auth/use-auth';
import { Button } from '@/components/ui/button';
import { roleLabel } from '@/lib/labels';
import { hasAnyPermission, hasPermission } from '@/lib/permissions';

export const Route = createFileRoute('/_app')({
  beforeLoad: ({ context, location }) => {
    if (!context.auth.isAuthenticated()) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      });
    }
  },
  component: AppLayout,
});

interface NavItem {
  label: string;
  to:
    | '/'
    | '/attendance'
    | '/leave'
    | '/approvals'
    | '/admin/employees'
    | '/admin/offices'
    | '/admin/schedules'
    | '/admin/leave-types'
    | '/admin/periods'
    | '/admin/audit';
  permission?: Permission;
  /** Shown when the role holds any of these (e.g. Approvals: leave or correction approvers). */
  anyOf?: readonly Permission[];
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Dashboard', to: '/' },
  { label: 'Attendance', to: '/attendance' },
  { label: 'Leave', to: '/leave' },
  {
    label: 'Approvals',
    to: '/approvals',
    anyOf: ['leave:approve', 'correction:approve'],
  },
  {
    label: 'Employees',
    to: '/admin/employees',
    permission: 'employees:manage',
  },
  { label: 'Offices', to: '/admin/offices', permission: 'employees:manage' },
  {
    label: 'Schedules',
    to: '/admin/schedules',
    permission: 'schedules:manage',
  },
  {
    label: 'Leave policy',
    to: '/admin/leave-types',
    permission: 'leave-policy:manage',
  },
  {
    label: 'Pay periods',
    to: '/admin/periods',
    permission: 'period:export',
  },
  { label: 'Audit log', to: '/admin/audit', permission: 'audit:read' },
];

function AppLayout() {
  const { auth, queryClient } = Route.useRouteContext();
  const session = useAuth();
  const navigate = Route.useNavigate();
  const employee = session.employee;

  const handleLogout = async () => {
    await auth.logout();
    queryClient.clear();
    await navigate({ to: '/login' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <div className="flex items-center gap-6">
          <span className="text-sm font-semibold tracking-tight">
            Office Attendance
          </span>
          <nav className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.filter((item) => {
              if (item.anyOf) {
                return hasAnyPermission(employee?.role, item.anyOf);
              }
              return (
                !item.permission ||
                hasPermission(employee?.role, item.permission)
              );
            }).map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                className="px-2 py-1 text-xs text-muted-foreground hover:text-foreground data-[status=active]:font-medium data-[status=active]:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <NotificationBell />
          <span className="text-xs text-muted-foreground">
            {employee ? `${employee.firstName} ${employee.lastName}` : ''}
            {employee ? ` · ${roleLabel(employee.role)}` : ''}
          </span>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}

function NotificationBell() {
  const session = useAuth();
  const canRead = hasPermission(session.employee?.role, 'notification:read');
  const unread = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: notificationsApi.unreadCount,
    enabled: canRead,
    refetchInterval: 60_000, // polling, no websocket in V1
  });
  if (!canRead) return null;
  const count = unread.data?.unreadCount ?? 0;
  return (
    <Link
      to="/notifications"
      className="relative px-2 py-1 text-muted-foreground hover:text-foreground"
      aria-label={
        count > 0 ? `Notifications, ${count} unread` : 'Notifications'
      }
    >
      <Bell className="size-4" />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center border border-border bg-destructive px-1 text-[10px] leading-none text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
