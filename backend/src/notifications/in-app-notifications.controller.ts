import { Controller, Delete, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentActor } from '../auth/current-actor.decorator.js';
import { InAppNotificationsService } from './in-app-notifications.service.js';

@Controller('notifications')
export class InAppNotificationsController {
  constructor(private readonly notifications: InAppNotificationsService) {}

  @Get()
  list(
    @CurrentActor() userId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.notifications.list(userId, limit, cursor);
  }

  @Get('unread-count')
  unreadCount(@CurrentActor() userId: string) {
    return this.notifications.unreadCount(userId);
  }

  @Patch('read-all')
  markAllRead(@CurrentActor() userId: string) {
    return this.notifications.markAllRead(userId);
  }

  @Patch(':id/read')
  markRead(@CurrentActor() userId: string, @Param('id') id: string) {
    return this.notifications.markRead(userId, id);
  }

  @Delete(':id')
  remove(@CurrentActor() userId: string, @Param('id') id: string) {
    return this.notifications.remove(userId, id);
  }

  @Delete()
  clear(@CurrentActor() userId: string) {
    return this.notifications.clear(userId);
  }
}
