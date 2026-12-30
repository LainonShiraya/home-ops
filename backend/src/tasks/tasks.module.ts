import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';
import { PointsController } from './points.controller.js';
import { TaskRecurrenceService } from './task-recurrence.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [NotificationsModule],
  controllers: [TasksController, PointsController],
  providers: [TasksService, TaskRecurrenceService],
})
export class TasksModule {}
