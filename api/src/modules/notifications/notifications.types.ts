export const NOTIFICATION_TYPES = [
  "leave.requested",
  "leave.approved",
  "leave.rejected",
  "leave.cancelled",
  "correction.requested",
  "correction.approved",
  "correction.rejected",
  "correction.cancelled",
  "attendance.incomplete",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationRow {
  id: string;
  recipientId: string;
  type: string;
  payload: unknown;
  readAt: Date | null;
  deliveryKey: string;
  createdAt: Date;
  updatedAt: Date;
}
