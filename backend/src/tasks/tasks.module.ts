import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';
import { PointsController } from './points.controller.js';

@Module({
  controllers: [TasksController, PointsController],
  providers: [TasksService],
})
export class TasksModule {}
