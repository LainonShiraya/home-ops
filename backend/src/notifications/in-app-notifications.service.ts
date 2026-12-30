import { BadRequestException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { notificationContent, type NotificationCategory } from './notification-content.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const RETENTION_DAYS = 90;
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

type NotificationCursor = { createdAt: string; id: string };

@Injectable()
export class InAppNotificationsService implements OnModuleInit, OnModuleDestroy {
  private retentionTimer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    void this.purgeExpired().catch(() => undefined);
    this.retentionTimer = setInterval(() => { void this.purgeExpired().catch(() => undefined); }, RETENTION_INTERVAL_MS);
    this.retentionTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.retentionTimer) clearInterval(this.retentionTimer);
  }

  async createForEvent(
    orm: typeof this.prisma.db.orm,
    eventKey: string,
    category: NotificationCategory,
    householdId: string,
    recipientUserId: string,
    actorId: string,
  ) {
    if (recipientUserId === actorId) return false;
    const membership = await orm.public.HouseholdMember.where({
      householdId,
      userId: recipientUserId,
      status: 'ACTIVE',
    }).first();
    if (!membership) return false;

    const recipientEventKey = `${eventKey}:${recipientUserId}`;
    const existing = await orm.public.Notification.where({ eventKey: recipientEventKey }).first();
    if (existing) return false;

    const content = notificationContent[category];
    await orm.public.Notification.create({
      id: randomUUID(),
      eventKey: recipientEventKey,
      category,
      recipientUserId,
      householdId,
      title: content.title,
      message: content.message,
      navigationPath: content.navigationPath,
      readAt: null,
      deletedAt: null,
    });
    return true;
  }

  async list(recipientUserId: string, rawLimit?: string, rawCursor?: string) {
    const limit = this.parseLimit(rawLimit);
    const cursor = rawCursor ? this.parseCursor(rawCursor) : undefined;
    const memberships = await this.prisma.db.orm.public.HouseholdMember
      .where({ userId: recipientUserId, status: 'ACTIVE' })
      .all();
    if (!memberships.length) return { notifications: [], nextCursor: null };

    const pages = await Promise.all(memberships.map(async (membership) => {
      const query = this.prisma.db.orm.public.Notification
        .where({ recipientUserId, householdId: membership.householdId, deletedAt: null })
        .orderBy([(notification) => notification.createdAt.desc(), (notification) => notification.id.desc()]);
      return cursor
        ? query.cursor(cursor).limit(limit + 1).all()
        : query.limit(limit + 1).all();
    }));
    const sorted = pages.flat().sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    const hasMore = sorted.length > limit;
    const notifications = sorted.slice(0, limit).map((notification) => this.toResponse(notification));
    const last = notifications.at(-1);
    return {
      notifications,
      nextCursor: hasMore && last ? this.encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }

  async unreadCount(recipientUserId: string) {
    const memberships = await this.prisma.db.orm.public.HouseholdMember
      .where({ userId: recipientUserId, status: 'ACTIVE' })
      .all();
    const rows = await Promise.all(memberships.map((membership) =>
      this.prisma.db.orm.public.Notification.where({
        recipientUserId,
        householdId: membership.householdId,
        readAt: null,
        deletedAt: null,
      }).all(),
    ));
    return { unreadCount: rows.reduce((count, items) => count + items.length, 0) };
  }

  async markRead(recipientUserId: string, notificationId: string) {
    const notification = await this.findVisible(recipientUserId, notificationId);
    if (!notification) throw new NotFoundException('Notification not found.');
    const updated = await this.prisma.db.orm.public.Notification.where({
      id: notification.id,
      recipientUserId,
      householdId: notification.householdId,
      deletedAt: null,
    }).updateFirst({ readAt: notification.readAt ?? new Date().toISOString() });
    if (!updated) throw new NotFoundException('Notification not found.');
    return this.toResponse(updated);
  }

  async markAllRead(recipientUserId: string) {
    const memberships = await this.prisma.db.orm.public.HouseholdMember
      .where({ userId: recipientUserId, status: 'ACTIVE' })
      .all();
    const now = new Date().toISOString();
    let updatedCount = 0;
    for (const membership of memberships) {
      const unread = await this.prisma.db.orm.public.Notification.where({
        recipientUserId,
        householdId: membership.householdId,
        readAt: null,
        deletedAt: null,
      }).all();
      for (const notification of unread) {
        const updated = await this.prisma.db.orm.public.Notification.where({
          id: notification.id,
          recipientUserId,
          householdId: membership.householdId,
          readAt: null,
          deletedAt: null,
        }).updateFirst({ readAt: now });
        if (updated) updatedCount += 1;
      }
    }
    return { updatedCount };
  }

  async remove(recipientUserId: string, notificationId: string) {
    const notification = await this.findOwned(recipientUserId, notificationId);
    if (!notification) throw new NotFoundException('Notification not found.');
    const updated = await this.prisma.db.orm.public.Notification.where({
      id: notification.id,
      recipientUserId,
      deletedAt: null,
    }).updateFirst({ deletedAt: new Date().toISOString() });
    if (!updated) throw new NotFoundException('Notification not found.');
    return { deleted: true };
  }

  async clear(recipientUserId: string) {
    const notifications = await this.prisma.db.orm.public.Notification
      .where({ recipientUserId, deletedAt: null })
      .all();
    const now = new Date().toISOString();
    let deletedCount = 0;
    for (const notification of notifications) {
      const updated = await this.prisma.db.orm.public.Notification.where({
        id: notification.id,
        recipientUserId,
        deletedAt: null,
      }).updateFirst({ deletedAt: now });
      if (updated) deletedCount += 1;
    }
    return { deletedCount };
  }

  private async findVisible(recipientUserId: string, notificationId: string) {
    const notification = await this.findOwned(recipientUserId, notificationId);
    if (!notification || notification.deletedAt !== null) return null;
    const membership = await this.prisma.db.orm.public.HouseholdMember.where({
      householdId: notification.householdId,
      userId: recipientUserId,
      status: 'ACTIVE',
    }).first();
    return membership ? notification : null;
  }

  private findOwned(recipientUserId: string, notificationId: string) {
    return this.prisma.db.orm.public.Notification.where({ id: notificationId, recipientUserId }).first();
  }

  private async purgeExpired() {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const expired = await this.prisma.db.orm.public.Notification
      .where((notification) => notification.createdAt.lt(cutoff))
      .all();
    for (const notification of expired) {
      await this.prisma.db.orm.public.Notification.where({ id: notification.id }).deleteFirst();
    }
  }

  private parseLimit(rawLimit?: string) {
    if (rawLimit === undefined) return DEFAULT_PAGE_SIZE;
    if (!/^\d+$/.test(rawLimit)) throw new BadRequestException('Notification limit must be a number.');
    const limit = Number(rawLimit);
    if (limit < 1 || limit > MAX_PAGE_SIZE) throw new BadRequestException(`Notification limit must be between 1 and ${MAX_PAGE_SIZE}.`);
    return limit;
  }

  private parseCursor(cursor: string): NotificationCursor {
    if (!/^[\w-]{1,256}$/.test(cursor)) throw new BadRequestException('Notification cursor is invalid.');
    try {
      const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Partial<NotificationCursor>;
      if (!value.id || typeof value.id !== 'string' || !value.createdAt || Number.isNaN(Date.parse(value.createdAt))) {
        throw new Error('Invalid cursor.');
      }
      return { id: value.id, createdAt: new Date(value.createdAt).toISOString() };
    } catch {
      throw new BadRequestException('Notification cursor is invalid.');
    }
  }

  private encodeCursor(cursor: NotificationCursor) {
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
  }

  private toResponse(notification: {
    id: string;
    category: string;
    householdId: string;
    title: string;
    message: string;
    navigationPath: string;
    createdAt: string;
    readAt: string | null;
  }) {
    return {
      id: notification.id,
      category: notification.category,
      householdId: notification.householdId,
      title: notification.title,
      message: notification.message,
      navigationPath: notification.navigationPath,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
    };
  }
}
