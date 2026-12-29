import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentActor, CurrentClerkUser } from '../auth/current-actor.decorator.js';
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { CreateHouseholdDto } from './dto/create-household.dto.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto.js';
import { HouseholdsService } from './households.service.js';

@Controller()
export class HouseholdsController {
  constructor(private readonly households: HouseholdsService) {}

  @Get('households')
  list(@CurrentActor() actorId: string) {
    return this.households.list(actorId);
  }

  @Post('households')
  create(@Body() dto: CreateHouseholdDto, @CurrentActor() actorId: string) {
    return this.households.create(dto, actorId);
  }

  @Get('households/:householdId')
  get(@Param('householdId') householdId: string, @CurrentActor() actorId: string) {
    return this.households.get(householdId, actorId);
  }

  @Get('households/:householdId/members')
  listMembers(@Param('householdId') householdId: string, @CurrentActor() actorId: string) {
    return this.households.listMembers(householdId, actorId);
  }

  @Post('households/:householdId/invitations')
  createInvitation(
    @Param('householdId') householdId: string,
    @Body() dto: CreateInvitationDto,
    @CurrentActor() actorId: string,
  ) {
    return this.households.createInvitation(householdId, dto, actorId);
  }

  @Delete('households/:householdId/invitations/:invitationId')
  revokeInvitation(
    @Param('householdId') householdId: string,
    @Param('invitationId') invitationId: string,
    @CurrentActor() actorId: string,
  ) {
    return this.households.revokeInvitation(householdId, invitationId, actorId);
  }

  @Patch('households/:householdId/members/:userId/role')
  updateMemberRole(
    @Param('householdId') householdId: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateMemberRoleDto,
    @CurrentActor() actorId: string,
  ) {
    return this.households.updateMemberRole(householdId, userId, dto, actorId);
  }

  @Delete('households/:householdId/members/:userId')
  removeMember(
    @Param('householdId') householdId: string,
    @Param('userId') userId: string,
    @CurrentActor() actorId: string,
  ) {
    return this.households.removeMember(householdId, userId, actorId);
  }

  @Post('invitations/accept')
  acceptInvitation(
    @Body() dto: AcceptInvitationDto,
    @CurrentActor() actorId: string,
    @CurrentClerkUser() clerkId: string,
  ) {
    return this.households.acceptInvitation(dto, actorId, clerkId);
  }
}
