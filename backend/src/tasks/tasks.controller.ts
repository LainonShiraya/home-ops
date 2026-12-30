import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentActor } from '../auth/current-actor.decorator.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { TasksService } from './tasks.service.js';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  findAll(
    @Query('householdId') householdId: string,
    @CurrentActor() actorId: string,
  ) {
    return this.tasksService.findAll(householdId, actorId);
  }

  @Post()
  create(@Body() dto: CreateTaskDto, @CurrentActor() actorId: string) {
    return this.tasksService.create(dto, actorId);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentActor() actorId: string,
  ) {
    return this.tasksService.update(id, dto, actorId);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.tasksService.remove(id, actorId);
  }

  @Post(':id/complete')
  complete(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string,
    @CurrentActor() actorId: string,
  ) {
    return this.tasksService.complete(id, actorId, idempotencyKey);
  }

  @Post(':id/reopen')
  reopen(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string,
    @CurrentActor() actorId: string,
  ) {
    return this.tasksService.reopen(id, actorId, idempotencyKey);
  }

  @Post(':id/skip')
  skip(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.tasksService.skip(id, actorId);
  }

  @Post(':id/restore-skip')
  restoreSkipped(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.tasksService.restoreSkipped(id, actorId);
  }

  @Post(':id/stop-recurrence')
  stopRecurrence(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.tasksService.stopRecurrence(id, actorId);
  }
}
