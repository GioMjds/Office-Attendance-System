import type {
  NotificationRow,
  NotificationType,
} from './notifications.types.js';

export function mapNotification(row: NotificationRow) {
  return {
    id: row.id,
    recipientId: row.recipientId,
    type: row.type as NotificationType,
    payload: row.payload,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    deliveryKey: row.deliveryKey,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
