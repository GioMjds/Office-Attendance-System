import { apiFetch } from '../client';
import { queryString } from '../query';
import type {
  AppNotification,
  Paginated,
  ReadAllResponse,
  UnreadCountResponse,
} from '../types';

export interface ListNotificationsParams {
  page?: number;
  limit?: number;
}

export const notificationsApi = {
  list: (params: ListNotificationsParams = {}) =>
    apiFetch<Paginated<AppNotification>>(
      `/notifications${queryString(params)}`,
    ),

  unreadCount: () =>
    apiFetch<UnreadCountResponse>('/notifications/unread-count'),

  markRead: (id: string) =>
    apiFetch<AppNotification>(`/notifications/${id}/read`, {
      method: 'PATCH',
    }),

  readAll: () =>
    apiFetch<ReadAllResponse>('/notifications/read-all', { method: 'POST' }),
};
