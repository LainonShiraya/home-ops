import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';
import { PointsController } from './points.controller.js';
import { TaskRecurrenceService } from './task-recurrence.service.js';

@Module({
  controllers: [TasksController, PointsController],
  providers: [TasksService, TaskRecurrenceService],
})
export class TasksModule {}
