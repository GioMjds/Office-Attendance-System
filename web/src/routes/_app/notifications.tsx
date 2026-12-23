import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from '@/api/services/notifications';
import type { AppNotification } from '@/api/types';
import { Badge } from '@/components/badge';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 20;

const TYPE_LABELS = {
  'leave.requested': 'Leave request',
  'leave.approved': 'Leave approved',
  'leave.rejected': 'Leave rejected',
  'leave.cancelled': 'Leave cancelled',
  'correction.requested': 'Correction request',
  'correction.approved': 'Correction approved',
  'correction.rejected': 'Correction rejected',
  'correction.cancelled': 'Correction cancelled',
  'attendance.incomplete': 'Incomplete day',
} satisfies Record<string, string>;

export const Route = createFileRoute('/_app/notifications')({
  component: NotificationsPage,
});

function NotificationsPage() {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['notifications', 'list', { page }],
    queryFn: () => notificationsApi.list({ page, limit: PAGE_SIZE }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
  const markRead = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: invalidate,
  });
  const readAll = useMutation({
    mutationFn: notificationsApi.readAll,
    onSuccess: invalidate,
  });

  const data = listQuery.data;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Decisions on your requests and days that need attention.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={readAll.isPending}
          onClick={() => readAll.mutate()}
        >
          Mark all read
        </Button>
      </div>

      {listQuery.isPending ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : listQuery.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(listQuery.error)}
        </p>
      ) : !data || data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing here yet.</p>
      ) : (
        <div className="flex flex-col border border-border">
          {data.items.map((notification) => (
            <NotificationRow
              key={notification.id}
              notification={notification}
              onMarkRead={() => markRead.mutate(notification.id)}
              marking={markRead.isPending}
            />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {data
            ? `${data.total} total · page ${data.page} of ${Math.max(data.totalPages, 1)}`
            : ' '}
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!data || page >= data.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}

function NotificationRow({
  notification,
  onMarkRead,
  marking,
}: {
  notification: AppNotification;
  onMarkRead: () => void;
  marking: boolean;
}) {
  const unread = notification.readAt === null;
  const workDate =
    typeof notification.payload['workDate'] === 'string'
      ? notification.payload['workDate']
      : null;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-sm">
            {TYPE_LABELS[notification.type] ?? notification.type}
          </span>
          {unread ? (
            <Badge tone="info">unread</Badge>
          ) : (
            <Badge tone="neutral">read</Badge>
          )}
        </div>
        <span className="text-xs text-muted-foreground">
          {workDate ? `${workDate} · ` : ''}
          {formatDateTime(notification.createdAt)}
        </span>
      </div>
      {unread && (
        <Button
          variant="outline"
          size="sm"
          disabled={marking}
          onClick={onMarkRead}
        >
          Mark read
        </Button>
      )}
    </div>
  );
}
