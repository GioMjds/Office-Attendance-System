import z from 'zod';
import { paginationQuerySchema } from '../../common/pagination/pagination.schema.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';

export const listNotificationsQuerySchema = paginationQuerySchema;

export const notificationResponseSchema = z.object({
  id: uuidSchema,
  recipientId: uuidSchema,
  type: z.string(),
  payload: z.unknown(),
  readAt: z.string().nullable(),
  deliveryKey: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const notificationListResponseSchema = z.object({
  items: z.array(notificationResponseSchema),
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  totalPages: z.number(),
});

export const unreadCountResponseSchema = z.object({
  unreadCount: z.number(),
});

export const readAllResponseSchema = z.object({
  updated: z.number(),
});

export type ListNotificationsQuery = z.infer<
  typeof listNotificationsQuerySchema
>;
