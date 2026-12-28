import { Controller, Get, Param } from '@nestjs/common';
import { CurrentActor } from '../auth/current-actor.decorator.js';
import { TasksService } from './tasks.service.js';

@Controller('households/:householdId/points')
export class PointsController {
  constructor(private readonly tasksService: TasksService) {}

  @Get('me')
  getMyBalance(
    @Param('householdId') householdId: string,
    @CurrentActor() actorId: string,
  ) {
    return this.tasksService.getBalance(householdId, actorId);
  }
}
