import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsEventsListener } from './notifications.events.listener.js';
import { ClockService } from '../../common/time/clock.service.js';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsEventsListener, ClockService],
})
export class NotificationsModule {}
