import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentActor } from '../auth/current-actor.decorator.js';
import { CreateRewardDto } from './dto/create-reward.dto.js';
import { UpdateRewardDto } from './dto/update-reward.dto.js';
import { RewardsService } from './rewards.service.js';

@Controller()
export class RewardsController {
  constructor(private readonly rewardsService: RewardsService) {}

  @Get('households/:householdId/rewards')
  findAll(@Param('householdId') householdId: string, @CurrentActor() actorId: string) {
    return this.rewardsService.findAll(householdId, actorId);
  }

  @Get('households/:householdId/redemptions')
  findRedemptions(@Param('householdId') householdId: string, @CurrentActor() actorId: string) {
    return this.rewardsService.findRedemptions(householdId, actorId);
  }

  @Post('rewards')
  create(@Body() dto: CreateRewardDto, @CurrentActor() actorId: string) {
    return this.rewardsService.create(dto, actorId);
  }

  @Patch('rewards/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateRewardDto,
    @CurrentActor() actorId: string,
  ) {
    return this.rewardsService.update(id, dto, actorId);
  }

  @Delete('rewards/:id')
  archive(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.rewardsService.archive(id, actorId);
  }

  @Post('rewards/:id/redemptions')
  redeem(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentActor() actorId: string,
  ) {
    return this.rewardsService.redeem(id, actorId, idempotencyKey);
  }

  @Post('redemptions/:id/approve')
  approve(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.rewardsService.approve(id, actorId);
  }

  @Post('redemptions/:id/reject')
  reject(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.rewardsService.reject(id, actorId);
  }

  @Post('redemptions/:id/cancel')
  cancel(@Param('id') id: string, @CurrentActor() actorId: string) {
    return this.rewardsService.cancel(id, actorId);
  }
}
