import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClerkAuthService } from './clerk-auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UserIdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clerk: ClerkAuthService,
  ) {}

  async resolve(clerkId: string) {
    const existing = await this.prisma.db.orm.public.User.where({ clerkId }).first();
    if (existing) {
      await this.ensureSettings(existing.id);
      return existing;
    }

    const profile = await this.clerk.getIdentityProfile(clerkId);
    if (!profile.emailVerified || !profile.email) {
      throw new UnauthorizedException('A verified primary Clerk email address is required.');
    }
    if (profile.emailVerified) {
      const emailMatch = await this.prisma.db.orm.public.User.where({ email: profile.email }).first();
      if (emailMatch) {
        try {
          const linked = await this.prisma.db.orm.public.User.where({ id: emailMatch.id, clerkId: null }).updateFirst({ clerkId });
          if (linked) {
            await this.ensureSettings(linked.id);
            return linked;
          }
        } catch (error) {
          if (this.isUniqueViolation(error)) throw new ConflictException('This Clerk account is already linked to another user.');
          throw error;
        }
        const raced = await this.prisma.db.orm.public.User.where({ clerkId }).first();
        if (raced) {
          await this.ensureSettings(raced.id);
          return raced;
        }
        throw new ConflictException('This account was linked while sign-in was completing. Please retry.');
      }
    }
    if (!this.isBootstrapEmail(profile.email) && !(await this.hasPendingInvitation(profile.email))) {
      throw new UnauthorizedException('A valid HomeOps invitation is required to create an account.');
    }
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const raced = await tx.orm.public.User.where({ clerkId }).first();
        if (raced) {
          await this.ensureSettings(raced.id, tx.orm);
          return raced;
        }
        const user = await tx.orm.public.User.create({
          id: randomUUID(),
          clerkId: profile.clerkId,
          email: profile.email,
          name: profile.name,
          username: profile.username,
        });
        await tx.orm.public.UserSettings.create({
          id: randomUUID(),
          userId: user.id,
          notificationsMuted: false,
        });
        return user;
      });
    } catch (error) {
      const afterRace = await this.prisma.db.orm.public.User.where({ clerkId }).first();
      if (afterRace) return afterRace;
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This Clerk account conflicts with an existing user email.');
      }
      throw error;
    }
  }

  async syncFromClerk(clerkId: string) {
    const user = await this.prisma.db.orm.public.User.where({ clerkId }).first();
    if (!user) throw new UnauthorizedException('The authenticated user is not synchronized.');
    const profile = await this.clerk.getIdentityProfile(clerkId);
    try {
      const updated = await this.prisma.db.transaction(async (tx) => {
        const result = await tx.orm.public.User.where({ id: user.id }).updateFirst({
          email: profile.email,
          name: profile.name,
          username: profile.username,
        });
        await this.ensureSettings(user.id, tx.orm);
        return result;
      });
      if (!updated) throw new UnauthorizedException();
      return updated;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This Clerk email is already linked to another user.');
      }
      throw error;
    }
  }

  async isBootstrapAccount(userId: string, orm: typeof this.prisma.db.orm = this.prisma.db.orm) {
    const user = await orm.public.User.where({ id: userId }).first();
    return Boolean(user && this.isBootstrapEmail(user.email));
  }

  async getSettings(userId: string) {
    await this.ensureSettings(userId);
    return this.prisma.db.orm.public.UserSettings.where({ userId }).first();
  }

  async setNotificationsMuted(userId: string, notificationsMuted: boolean) {
    await this.ensureSettings(userId);
    return this.prisma.db.orm.public.UserSettings.where({ userId }).updateFirst({
      notificationsMuted,
    });
  }

  private async ensureSettings(userId: string, orm: typeof this.prisma.db.orm = this.prisma.db.orm) {
    const settings = await orm.public.UserSettings.where({ userId }).first();
    if (settings) return settings;
    return orm.public.UserSettings.create({
      id: randomUUID(),
      userId,
      notificationsMuted: false,
    });
  }

  private isBootstrapEmail(email: string) {
    const bootstrapEmails = (process.env.CLERK_BOOTSTRAP_EMAILS ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    return bootstrapEmails.includes(email.trim().toLowerCase());
  }

  private async hasPendingInvitation(email: string) {
    const invitations = await this.prisma.db.orm.public.HouseholdInvitation
      .where({ email: email.trim().toLowerCase(), status: 'PENDING' })
      .all();
    const now = Date.now();
    return invitations.some((invitation) => Date.parse(invitation.expiresAt) > now);
  }

  private isUniqueViolation(error: unknown) {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { code?: string; sqlState?: string; cause?: { code?: string } };
    return [candidate.code, candidate.sqlState, candidate.cause?.code].includes('23505');
  }
}
