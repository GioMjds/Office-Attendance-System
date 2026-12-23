import { Injectable, Logger } from '@nestjs/common';
import { notFound } from '../../common/errors/domain.exception.js';
import {
  paginatedResult,
  resolvePagination,
} from '../../common/pagination/pagination.js';
import { ClockService } from '../../common/time/clock.service.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { isUniqueViolation } from '../../common/utils/unique-violation.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { ListNotificationsQuery } from './notifications.schema.js';
import type { NotificationType } from './notifications.types.js';
import { mapNotification } from './notifications.utils.js';
import type { NotificationRow } from './notifications.types.js';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  async createForRecipient(input: {
    recipientId: string;
    type: NotificationType;
    payload: Record<string, string>;
    deliveryKey: string;
  }) {
    try {
      return await this.prisma.db.orm.public.Notification.create({
        recipientId: input.recipientId,
        type: input.type,
        payload: input.payload,
        deliveryKey: input.deliveryKey,
      });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async list(actor: AuthenticatedActor, query: ListNotificationsQuery) {
    const page = resolvePagination(query);
    const rows = (await this.prisma.db.orm.public.Notification.where({
      recipientId: actor.employeeId,
    })
      .orderBy((n) => n.createdAt.desc())
      .all()) as NotificationRow[];
    const slice = rows.slice(page.offset, page.offset + page.limit);
    return paginatedResult(slice.map(mapNotification), rows.length, page);
  }

  async unreadCount(actor: AuthenticatedActor) {
    const rows = (await this.prisma.db.orm.public.Notification.where({
      recipientId: actor.employeeId,
    }).all()) as NotificationRow[];
    return { unreadCount: rows.filter((r) => r.readAt === null).length };
  }

  async markRead(actor: AuthenticatedActor, id: string) {
    const row = (await this.prisma.db.orm.public.Notification.where({
      id,
    }).first()) as NotificationRow | null;
    if (!row || row.recipientId !== actor.employeeId)
      throw notFound('NOTIFICATION_NOT_FOUND', 'Notification not found.');
    if (row.readAt) return mapNotification(row); // idempotent
    const updated = (await this.prisma.db.orm.public.Notification.where({
      id,
    }).update({ readAt: this.clock.now() })) as NotificationRow | null;
    if (!updated)
      throw notFound('NOTIFICATION_NOT_FOUND', 'Notification not found.');
    return mapNotification(updated);
  }

  async readAll(actor: AuthenticatedActor) {
    const rows = (await this.prisma.db.orm.public.Notification.where({
      recipientId: actor.employeeId,
    }).all()) as NotificationRow[];
    const unread = rows.filter((r) => r.readAt === null);
    const now = this.clock.now();
    for (const row of unread) {
      await this.prisma.db.orm.public.Notification.where({ id: row.id }).update(
        {
          readAt: now,
        },
      );
    }
    this.logger.log(`Marked ${unread.length} notification(s) read.`);
    return { updated: unread.length };
  }
}
