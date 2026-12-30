import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { UserIdentityService } from '../auth/user-identity.service.js';
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { CreateHouseholdDto } from './dto/create-household.dto.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identities: UserIdentityService,
  ) {}

  async list(actorId: string) {
    return this.prisma.db.orm.public.HouseholdMember
      .where({ userId: actorId, status: 'ACTIVE' })
      .include('household', (household) => household.select('id', 'name', 'timeZone'))
      .all();
  }

  async get(householdId: string, actorId: string) {
    await this.requireActiveMember(householdId, actorId);
    const household = await this.prisma.db.orm.public.Household.where({ id: householdId }).first();
    if (!household) throw new NotFoundException('Household not found.');
    return household;
  }

  create(dto: CreateHouseholdDto, actorId: string) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Household name is required.');
    return this.prisma.db.transaction(async (tx) => {
      const membership = await tx.orm.public.HouseholdMember
        .where({ userId: actorId, status: 'ACTIVE' })
        .forUpdate()
        .first();
      if (!membership && !(await this.identities.isBootstrapAccount(actorId, tx.orm))) {
        throw new ForbiddenException('An active household membership or an approved bootstrap account is required.');
      }
      const now = new Date().toISOString();
      const household = await tx.orm.public.Household.create({
        id: randomUUID(),
        name,
      });
      await tx.orm.public.HouseholdMember.create({
        id: randomUUID(),
        householdId: household.id,
        userId: actorId,
        role: 'OWNER',
        status: 'ACTIVE',
        joinedAt: now,
        endedAt: null,
      });
      return { ...household, role: 'OWNER' as const };
    });
  }

  async listMembers(householdId: string, actorId: string) {
    await this.requireActiveMember(householdId, actorId);
    return this.prisma.db.orm.public.HouseholdMember
      .where({ householdId, status: 'ACTIVE' })
      .include('user', (user) => user.select('id', 'email', 'name', 'username'))
      .all();
  }

  async createInvitation(
    householdId: string,
    dto: CreateInvitationDto,
    actorId: string,
  ) {
    const email = dto.email.trim().toLowerCase();
    const origin = process.env.FRONTEND_ORIGIN?.trim().replace(/\/$/, '');
    if (!origin) throw new ServiceUnavailableException('FRONTEND_ORIGIN must be configured.');
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

    const invitation = await this.prisma.db.transaction(async (tx) => {
      await this.requireOwner(householdId, actorId, tx.orm);
      const previous = await tx.orm.public.HouseholdInvitation.where({
        householdId,
        email,
        status: 'PENDING',
      }).forUpdate().first();
      if (previous && Date.parse(previous.expiresAt) > now.getTime()) {
        throw new ConflictException('A pending invitation already exists for this email.');
      }
      if (previous) {
        await tx.orm.public.HouseholdInvitation.where({ id: previous.id }).updateFirst({
          status: 'EXPIRED',
        });
      }
      return tx.orm.public.HouseholdInvitation.create({
        id: randomUUID(),
        householdId,
        email,
        tokenHash,
        status: 'PENDING',
        createdById: actorId,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        acceptedAt: null,
        acceptedById: null,
        revokedAt: null,
      });
    });

    return {
      id: invitation.id,
      email: invitation.email,
      expiresAt: invitation.expiresAt,
      inviteUrl: `${origin}/invitations/accept?token=${encodeURIComponent(token)}`,
    };
  }

  async revokeInvitation(householdId: string, invitationId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      await this.requireOwner(householdId, actorId, tx.orm);
      const invitation = await tx.orm.public.HouseholdInvitation.where({
        id: invitationId,
        householdId,
      }).forUpdate().first();
      if (!invitation) throw new NotFoundException('Invitation not found.');
      if (invitation.status !== 'PENDING') {
        throw new ConflictException('Only a pending invitation can be revoked.');
      }
      if (Date.parse(invitation.expiresAt) <= Date.now()) {
        return tx.orm.public.HouseholdInvitation.where({ id: invitation.id }).updateFirst({
          status: 'EXPIRED',
        });
      }
      return tx.orm.public.HouseholdInvitation.where({ id: invitation.id }).updateFirst({
        status: 'REVOKED',
        revokedAt: new Date().toISOString(),
      });
    });
  }

  async acceptInvitation(dto: AcceptInvitationDto, actorId: string, clerkId: string) {
    const profile = await this.identities.syncFromClerk(clerkId);
    const tokenHash = createHash('sha256').update(dto.token).digest('hex');
    const outcome = await this.prisma.db.transaction(async (tx) => {
      const invitation = await tx.orm.public.HouseholdInvitation.where({ tokenHash }).forUpdate().first();
      if (!invitation) throw new NotFoundException('Invitation not found.');
      if (invitation.status !== 'PENDING') {
        throw new ConflictException('This invitation has already been used or revoked.');
      }
      if (Date.parse(invitation.expiresAt) <= Date.now()) {
        await tx.orm.public.HouseholdInvitation.where({ id: invitation.id }).updateFirst({
          status: 'EXPIRED',
        });
        return { expired: true as const };
      }
      if (profile.email.trim().toLowerCase() !== invitation.email) {
        throw new ForbiddenException('This invitation belongs to a different email address.');
      }
      const existing = await tx.orm.public.HouseholdMember.where({
        householdId: invitation.householdId,
        userId: actorId,
      }).forUpdate().first();
      if (existing?.status === 'ACTIVE') {
        throw new ConflictException('You are already an active member of this household.');
      }
      if (existing) {
        await tx.orm.public.HouseholdMember.where({ id: existing.id }).updateFirst({
          role: 'MEMBER',
          status: 'ACTIVE',
          joinedAt: new Date().toISOString(),
          endedAt: null,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await tx.orm.public.HouseholdMember.create({
          id: randomUUID(),
          householdId: invitation.householdId,
          userId: actorId,
          role: 'MEMBER',
          status: 'ACTIVE',
          joinedAt: new Date().toISOString(),
          endedAt: null,
        });
      }
      const accepted = await tx.orm.public.HouseholdInvitation.where({ id: invitation.id }).updateFirst({
        status: 'ACCEPTED',
        acceptedAt: new Date().toISOString(),
        acceptedById: actorId,
      });
      const household = await tx.orm.public.Household.where({ id: invitation.householdId }).first();
      return { expired: false as const, household, invitation: accepted };
    });
    if (outcome.expired) throw new ConflictException('This invitation has expired.');
    return { household: outcome.household, membershipRole: 'MEMBER' as const };
  }

  async updateMemberRole(
    householdId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
    actorId: string,
  ) {
    return this.prisma.db.transaction(async (tx) => {
      await this.requireOwner(householdId, actorId, tx.orm);
      const target = await tx.orm.public.HouseholdMember.where({
        householdId,
        userId: targetUserId,
      }).forUpdate().first();
      if (!target || target.status !== 'ACTIVE') throw new NotFoundException('Active member not found.');
      if (target.role === 'OWNER') {
        throw new ConflictException('The household owner role cannot be changed here.');
      }
      return tx.orm.public.HouseholdMember.where({ id: target.id }).updateFirst({
        role: dto.role,
        updatedAt: new Date().toISOString(),
      });
    });
  }

  async removeMember(householdId: string, targetUserId: string, actorId: string) {
    return this.prisma.db.transaction(async (tx) => {
      await this.requireOwner(householdId, actorId, tx.orm);
      const target = await tx.orm.public.HouseholdMember.where({
        householdId,
        userId: targetUserId,
      }).forUpdate().first();
      if (!target || target.status !== 'ACTIVE') throw new NotFoundException('Active member not found.');
      if (target.role === 'OWNER') throw new ConflictException('The household owner cannot be removed.');
      return tx.orm.public.HouseholdMember.where({ id: target.id }).updateFirst({
        status: 'REMOVED',
        endedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });
  }

  private async requireOwner(
    householdId: string,
    userId: string,
    orm: typeof this.prisma.db.orm = this.prisma.db.orm,
  ) {
    const member = await this.requireActiveMember(householdId, userId, orm, true);
    if (member.role !== 'OWNER') {
      throw new ForbiddenException('Only the household owner can manage members and invitations.');
    }
    return member;
  }

  private async requireActiveMember(
    householdId: string,
    userId: string,
    orm: typeof this.prisma.db.orm = this.prisma.db.orm,
    lock = false,
  ) {
    const query = orm.public.HouseholdMember.where({ householdId, userId, status: 'ACTIVE' });
    const member = lock ? await query.forUpdate().first() : await query.first();
    if (!member) throw new ForbiddenException('An active household membership is required.');
    return member;
  }
}
