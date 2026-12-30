import { Body, Controller, Delete, Get, Patch, Post } from '@nestjs/common';
import { CurrentActor } from '../auth/current-actor.decorator.js';
import { NotificationsService } from './notifications.service.js';
import { PushEndpointDto, PushPreferencesDto, PushSubscriptionDto } from './push.dto.js';

@Controller('notifications/push')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('config')
  config() {
    return this.notifications.getPublicConfig();
  }

  @Get('preferences')
  preferences(@CurrentActor() userId: string) {
    return this.notifications.getPreferences(userId);
  }

  @Patch('preferences')
  updatePreferences(@CurrentActor() userId: string, @Body() dto: PushPreferencesDto) {
    return this.notifications.updatePreferences(userId, dto);
  }

  @Post('subscriptions')
  subscribe(@CurrentActor() userId: string, @Body() dto: PushSubscriptionDto) {
    return this.notifications.registerSubscription(userId, dto.endpoint, dto.p256dh, dto.auth);
  }

  @Delete('subscriptions')
  unsubscribe(@CurrentActor() userId: string, @Body() dto: PushEndpointDto) {
    return this.notifications.removeSubscription(userId, dto.endpoint);
  }

  @Post('subscriptions/status')
  status(@CurrentActor() userId: string, @Body() dto: PushEndpointDto) {
    return this.notifications.deviceStatus(userId, dto.endpoint);
  }
}
