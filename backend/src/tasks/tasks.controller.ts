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
import { CreateChecklistItemDto, UpdateChecklistItemDto } from './dto/checklist-item.dto.js';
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

  @Post(':id/checklist')
  addChecklistItem(@Param('id') id: string, @Body() dto: CreateChecklistItemDto, @CurrentActor() actorId: string) {
    return this.tasksService.addChecklistItem(id, dto.content, actorId);
  }

  @Patch(':id/checklist/:itemId')
  updateChecklistItem(@Param('id') id: string, @Param('itemId') itemId: string, @Body() dto: UpdateChecklistItemDto, @CurrentActor() actorId: string) {
    return this.tasksService.updateChecklistItem(id, itemId, dto, actorId);
  }

  @Delete(':id/checklist/:itemId')
  removeChecklistItem(@Param('id') id: string, @Param('itemId') itemId: string, @CurrentActor() actorId: string) {
    return this.tasksService.removeChecklistItem(id, itemId, actorId);
  }
}
