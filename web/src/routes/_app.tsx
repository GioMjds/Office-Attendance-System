import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { useAuth } from '@/auth/use-auth';
import { Button } from '@/components/ui/button';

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

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/' },
  { label: 'Attendance', to: '/attendance' },
  { label: 'Leave', to: '/leave' },
] as const;

function AppLayout() {
  const { auth, queryClient } = Route.useRouteContext();
  const session = useAuth();
  const navigate = Route.useNavigate();
  const employee = session.employee;

  const handleLogout = async () => {
    await auth.logout();
    queryCacheReset(queryClient);
    await navigate({ to: '/login' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <div className="flex items-center gap-6">
          <span className="text-sm font-semibold tracking-tight">
            Office Attendance
          </span>
          <nav className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.to}
                href={item.to}
                className="px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {employee ? `${employee.firstName} ${employee.lastName}` : ''}
            {employee ? ` · ${employee.role}` : ''}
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

function queryCacheReset(queryClient: { clear: () => void }): void {
  queryClient.clear();
}
