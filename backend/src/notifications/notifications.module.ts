import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { InAppNotificationsController } from './in-app-notifications.controller.js';
import { InAppNotificationsService } from './in-app-notifications.service.js';

@Module({
  controllers: [NotificationsController, InAppNotificationsController],
  providers: [NotificationsService, InAppNotificationsService],
  exports: [NotificationsService, InAppNotificationsService],
})
export class NotificationsModule {}
