import { Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { uuidSchema } from '../../common/schemas/uuid.schema.js';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { NotificationsService } from './notifications.service.js';
import {
  listNotificationsQuerySchema,
  type ListNotificationsQuery,
} from './notifications.schema.js';

@ApiTags('notifications')
@ApiBearerAuth('access-token')
@ApiCommonErrors(400, 401, 403, 404)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermission('notification:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List my notifications (newest first, paginated)' })
  list(
    @CurrentActor() actor: AuthenticatedActor,
    @Query({ schema: listNotificationsQuerySchema })
    query: ListNotificationsQuery,
  ) {
    return this.notifications.list(actor, query);
  }

  @Get('unread-count')
  @RequirePermission('notification:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Count my unread notifications' })
  unreadCount(@CurrentActor() actor: AuthenticatedActor) {
    return this.notifications.unreadCount(actor);
  }

  @Patch(':id/read')
  @RequirePermission('notification:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark one of my notifications read (idempotent)' })
  markRead(
    @CurrentActor() actor: AuthenticatedActor,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.notifications.markRead(actor, id);
  }

  @Post('read-all')
  @RequirePermission('notification:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark all my unread notifications read' })
  readAll(@CurrentActor() actor: AuthenticatedActor) {
    return this.notifications.readAll(actor);
  }
}
