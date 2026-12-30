import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { randomUUID } from 'node:crypto';
import { sendNotification, setVapidDetails, type Subscription } from 'web-push';
import { PrismaService } from '../prisma/prisma.service.js';
import { InAppNotificationsService } from './in-app-notifications.service.js';
import { notificationContent, type NotificationCategory } from './notification-content.js';

export type PushCategory = NotificationCategory;
export type PushPreferences = {
  enabled: boolean;
  taskAssigned: boolean;
  taskCompleted: boolean;
  rewardRedeemed: boolean;
  rewardApproved: boolean;
  rewardRejected: boolean;
};

const DEFAULT_PREFERENCES: PushPreferences = {
  enabled: false,
  taskAssigned: false,
  taskCompleted: false,
  rewardRedeemed: false,
  rewardApproved: false,
  rewardRejected: false,
};
const PREFERENCE_FIELD: Record<PushCategory, keyof PushPreferences> = {
  TASK_ASSIGNED: 'taskAssigned',
  TASK_COMPLETED: 'taskCompleted',
  REWARD_REDEEMED: 'rewardRedeemed',
  REWARD_APPROVED: 'rewardApproved',
  REWARD_REJECTED: 'rewardRejected',
};
const TRUSTED_PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);
const MAX_ATTEMPTS = 5;
const LEASE_MS = 60_000;
const MIN_POLL_INTERVAL_MS = 5_000;
const MAX_POLL_INTERVAL_MS = 60_000;
const WAKE_DELAY_MS = 25;
const CLEANUP_INTERVAL_MS = 12 * 60 * 60 * 1000;
const CLEANUP_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function safeErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'statusCode' in error) {
    const status = Number((error as { statusCode?: unknown }).statusCode);
    if (Number.isInteger(status) && status >= 100 && status <= 599) return `HTTP_${status}`;
  }
  if (error instanceof Error && error.name === 'TimeoutError') return 'TIMEOUT';
  return 'DELIVERY_ERROR';
}

export function planDeliveryFailure(error: unknown, attempt: number, now = Date.now()) {
  const code = safeErrorCode(error);
  const removeSubscription = code === 'HTTP_404' || code === 'HTTP_410';
  const retry = !removeSubscription && attempt < MAX_ATTEMPTS;
  const delayMs = Math.min(60 * 60_000, 30_000 * (2 ** Math.max(0, attempt - 1)));
  return { code, removeSubscription, retry, availableAt: new Date(now + delayMs).toISOString() };
}

export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = address.split('.').map(Number);
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 192 && b === 0 && c === 0) return false;
    if (a === 192 && b === 0 && c === 2) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    if (normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb') || normalized.startsWith('ff')) return false;
    if (normalized.startsWith('2001:db8:')) return false;
    return normalized.startsWith('2') || normalized.startsWith('3');
  }
  return false;
}

export function subscriptionBelongsTo(subscriptionUserId: string, recipientUserId: string) {
  return subscriptionUserId === recipientUserId;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private poller?: NodeJS.Timeout;
  private pollInFlight?: Promise<void>;
  private pollDelayMs = MIN_POLL_INTERVAL_MS;
  private wakeRequested = false;
  private lastCleanup = 0;
  private readonly vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
  private readonly vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
  private readonly vapidSubject = process.env.VAPID_SUBJECT?.trim() ?? '';
  private configured = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inAppNotifications: InAppNotificationsService = new InAppNotificationsService(prisma),
  ) {
    if (this.vapidPublicKey && this.vapidPrivateKey && /^(mailto:|https:\/\/)/.test(this.vapidSubject)) {
      try {
        setVapidDetails(this.vapidSubject, this.vapidPublicKey, this.vapidPrivateKey);
        this.configured = true;
      } catch {
        this.logger.warn('Web Push configuration is invalid; delivery remains disabled.');
      }
    }
  }

  onModuleInit() {
    this.schedulePoll(this.pollDelayMs);
  }

  async onModuleDestroy() {
    if (this.poller) clearTimeout(this.poller);
    await this.pollInFlight;
    if (this.poller) clearTimeout(this.poller);
    this.poller = undefined;
  }

  getPublicConfig() {
    return { configured: this.configured, publicKey: this.configured ? this.vapidPublicKey : null };
  }

  async getPreferences(userId: string): Promise<PushPreferences> {
    const row = await this.prisma.db.orm.public.PushNotificationPreference.where({ userId }).first();
    return row ? {
      enabled: row.enabled,
      taskAssigned: row.taskAssigned,
      taskCompleted: row.taskCompleted,
      rewardRedeemed: row.rewardRedeemed,
      rewardApproved: row.rewardApproved,
      rewardRejected: row.rewardRejected,
    } : { ...DEFAULT_PREFERENCES };
  }

  async updatePreferences(userId: string, patch: Partial<PushPreferences>): Promise<PushPreferences> {
    let row = await this.prisma.db.orm.public.PushNotificationPreference.where({ userId }).first();
    if (!row) {
      try {
        row = await this.prisma.db.orm.public.PushNotificationPreference.create({ id: randomUUID(), userId, ...DEFAULT_PREFERENCES });
      } catch (error) {
        if (!this.isUniqueViolation(error)) throw error;
        row = await this.prisma.db.orm.public.PushNotificationPreference.where({ userId }).first();
      }
    }
    if (!row) throw new Error('Notification preference could not be saved.');
    const updated = await this.prisma.db.orm.public.PushNotificationPreference.where({ id: row.id }).updateFirst(patch);
    if (!updated) throw new Error('Notification preference could not be saved.');
    return this.getPreferences(userId);
  }

  async registerSubscription(userId: string, endpoint: string, p256dh: string, auth: string) {
    await this.validateEndpoint(endpoint);
    const publicKey = Buffer.from(p256dh, 'base64url');
    const authKey = Buffer.from(auth, 'base64url');
    if (!/^[A-Za-z0-9_-]+$/.test(p256dh) || publicKey.length !== 65 || publicKey[0] !== 4 || !/^[A-Za-z0-9_-]+$/.test(auth) || authKey.length !== 16) {
      throw new BadRequestException('Dane subskrypcji powiadomień są nieprawidłowe.');
    }
    const existing = await this.prisma.db.orm.public.PushSubscription.where({ endpoint }).first();
    const now = new Date().toISOString();
    if (existing) {
      await this.prisma.db.orm.public.PushSubscription.where({ id: existing.id }).updateFirst({ userId, p256dh, auth, disabledAt: null, updatedAt: now });
    } else {
      try {
        await this.prisma.db.orm.public.PushSubscription.create({ id: randomUUID(), userId, endpoint, p256dh, auth, disabledAt: null, updatedAt: now });
      } catch (error) {
        if (!this.isUniqueViolation(error)) throw error;
        const raced = await this.prisma.db.orm.public.PushSubscription.where({ endpoint }).first();
        if (!raced) throw error;
        await this.prisma.db.orm.public.PushSubscription.where({ id: raced.id }).updateFirst({ userId, p256dh, auth, disabledAt: null, updatedAt: now });
      }
    }
    return { active: true };
  }

  async removeSubscription(userId: string, endpoint: string) {
    await this.validateEndpoint(endpoint);
    const owned = await this.prisma.db.orm.public.PushSubscription.where({ userId, endpoint }).first();
    if (owned) await this.prisma.db.orm.public.PushSubscription.where({ id: owned.id }).deleteFirst();
    return { removed: Boolean(owned) };
  }

  async deviceStatus(userId: string, endpoint: string) {
    await this.validateEndpoint(endpoint);
    const row = await this.prisma.db.orm.public.PushSubscription.where({ userId, endpoint }).first();
    return { active: Boolean(row && row.disabledAt === null), configured: this.configured };
  }

  async enqueue(
    orm: typeof this.prisma.db.orm,
    eventKey: string,
    category: PushCategory,
    householdId: string,
    recipientUserId: string,
    actorId: string,
  ) {
    const activeRecipient = await this.inAppNotifications.createForEvent(
      orm, eventKey, category, householdId, recipientUserId, actorId,
    );
    if (!activeRecipient || !this.configured) return;
    const preference = await orm.public.PushNotificationPreference.where({ userId: recipientUserId }).first();
    if (!preference?.enabled || !preference[PREFERENCE_FIELD[category]]) return;
    const navigationPath = notificationContent[category].navigationPath;
    await orm.public.PushNotificationOutbox.create({
      id: randomUUID(), eventKey: `${eventKey}:${recipientUserId}`, category, recipientUserId, householdId, navigationPath,
      status: 'PENDING', attempts: 0, lastErrorCode: null, leaseUntil: null, sentAt: null,
    });
    this.wakeWorker();
  }

  private async drain() {
    const now = new Date().toISOString();
    const [pendingEvents, processingEvents] = await Promise.all([
      this.prisma.db.orm.public.PushNotificationOutbox
        .where({ status: 'PENDING' })
        .where((event) => event.availableAt.lte(now))
        .orderBy((event) => event.availableAt.asc())
        .limit(20)
        .all(),
      this.prisma.db.orm.public.PushNotificationOutbox
        .where({ status: 'PROCESSING' })
        .where((event) => event.leaseUntil.lte(now))
        .orderBy((event) => event.leaseUntil.asc())
        .limit(20)
        .all(),
    ]);
    const due = [...pendingEvents, ...processingEvents];
    for (const event of due.slice(0, 20)) {
      try { await this.processEvent(event.id); }
      catch { this.logger.warn('A push outbox item could not be processed.'); }
    }
    const cleanupTime = Date.now();
    if (cleanupTime - this.lastCleanup > CLEANUP_INTERVAL_MS) {
      await this.cleanupOldEvents();
      this.lastCleanup = cleanupTime;
    }
    return due.length;
  }

  private async processEvent(id: string) {
    const claimed = await this.prisma.db.transaction(async (tx) => {
      const event = await tx.orm.public.PushNotificationOutbox.where({ id }).forUpdate().first();
      if (!event) return null;
      const due = event.status === 'PENDING'
        ? new Date(event.availableAt).getTime() <= Date.now()
        : event.status === 'PROCESSING' && event.leaseUntil !== null && new Date(event.leaseUntil).getTime() <= Date.now();
      if (!due) return null;
      if (event.attempts >= MAX_ATTEMPTS) {
        await tx.orm.public.PushNotificationOutbox.where({ id }).updateFirst({ status: 'FAILED', leaseUntil: null, lastErrorCode: 'PROCESSING_FAILED' });
        return null;
      }
      const leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
      await tx.orm.public.PushNotificationOutbox.where({ id }).updateFirst({ status: 'PROCESSING', leaseUntil, attempts: event.attempts + 1 });
      return event;
    });
    if (!claimed) return;

    const [preferences, membership] = await Promise.all([
      this.getPreferences(claimed.recipientUserId),
      this.prisma.db.orm.public.HouseholdMember.where({ householdId: claimed.householdId, userId: claimed.recipientUserId, status: 'ACTIVE' }).first(),
    ]);
    if (!membership || !preferences.enabled || !preferences[PREFERENCE_FIELD[claimed.category]]) {
      await this.prisma.db.orm.public.PushNotificationOutbox.where({ id }).updateFirst({ status: 'SENT', sentAt: new Date().toISOString(), leaseUntil: null });
      return;
    }

    const subscriptions = await this.prisma.db.orm.public.PushSubscription.where({ userId: claimed.recipientUserId, disabledAt: null }).all();
    const existingDeliveries = await this.prisma.db.orm.public.PushNotificationDelivery.where({ outboxId: id }).all();
    const existingIds = new Set(existingDeliveries.map((row) => row.subscriptionId));
    for (const subscription of subscriptions) {
      if (existingIds.has(subscription.id)) continue;
      await this.prisma.db.orm.public.PushNotificationDelivery.create({ id: randomUUID(), outboxId: id, subscriptionId: subscription.id, status: 'PENDING', attempts: 0, lastErrorCode: null, leaseUntil: null, sentAt: null });
    }
    const deliveries = await this.prisma.db.orm.public.PushNotificationDelivery.where({ outboxId: id }).all();
    for (const delivery of deliveries) {
      const deliveryDue = delivery.status === 'PENDING'
        ? new Date(delivery.availableAt).getTime() <= Date.now()
        : delivery.status === 'PROCESSING' && delivery.leaseUntil !== null && new Date(delivery.leaseUntil).getTime() <= Date.now();
      if (!deliveryDue) continue;
      await this.sendDelivery(delivery.id, claimed);
    }
    const finalDeliveries = await this.prisma.db.orm.public.PushNotificationDelivery.where({ outboxId: id }).all();
    const pending = finalDeliveries.filter((row) => row.status === 'PENDING');
    if (pending.length > 0) {
      const next = Math.min(...pending.map((row) => new Date(row.availableAt).getTime()));
      await this.prisma.db.orm.public.PushNotificationOutbox.where({ id }).updateFirst({ status: 'PENDING', availableAt: new Date(next).toISOString(), leaseUntil: null });
    } else {
      await this.prisma.db.orm.public.PushNotificationOutbox.where({ id }).updateFirst({ status: 'SENT', sentAt: new Date().toISOString(), leaseUntil: null });
    }
  }

  private async sendDelivery(deliveryId: string, event: { category: PushCategory; navigationPath: string; householdId: string; recipientUserId: string }) {
    const data = await this.prisma.db.transaction(async (tx) => {
      const delivery = await tx.orm.public.PushNotificationDelivery.where({ id: deliveryId }).forUpdate().first();
      if (!delivery) return null;
      const due = delivery.status === 'PENDING'
        ? new Date(delivery.availableAt).getTime() <= Date.now()
        : delivery.status === 'PROCESSING' && delivery.leaseUntil !== null && new Date(delivery.leaseUntil).getTime() <= Date.now();
      if (!due) return null;
      const [preference, membership] = await Promise.all([
        tx.orm.public.PushNotificationPreference.where({ userId: event.recipientUserId }).first(),
        tx.orm.public.HouseholdMember.where({ householdId: event.householdId, userId: event.recipientUserId, status: 'ACTIVE' }).first(),
      ]);
      if (!membership || !preference?.enabled || !preference[PREFERENCE_FIELD[event.category]]) {
        await tx.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({
          status: 'FAILED',
          leaseUntil: null,
          lastErrorCode: !membership ? 'MEMBERSHIP_INACTIVE' : 'PREFERENCE_DISABLED',
        });
        return null;
      }
      const subscription = await tx.orm.public.PushSubscription.where({ id: delivery.subscriptionId }).first();
      if (!subscription || subscription.disabledAt !== null) {
        await tx.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({ status: 'FAILED', lastErrorCode: 'SUBSCRIPTION_INACTIVE' });
        return null;
      }
      if (!subscriptionBelongsTo(subscription.userId, event.recipientUserId)) {
        await tx.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({ status: 'FAILED', lastErrorCode: 'SUBSCRIPTION_REASSIGNED' });
        return null;
      }
      await tx.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({ status: 'PROCESSING', leaseUntil: new Date(Date.now() + LEASE_MS).toISOString(), attempts: delivery.attempts + 1 });
      return { delivery, subscription };
    });
    if (!data) return;
    try {
      await this.validateEndpoint(data.subscription.endpoint);
      await sendNotification({ endpoint: data.subscription.endpoint, keys: { p256dh: data.subscription.p256dh, auth: data.subscription.auth } } satisfies Subscription, JSON.stringify(this.payload(event.category, event.navigationPath)), { TTL: 60, timeout: 10_000, urgency: 'normal' });
      await this.prisma.db.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({ status: 'SENT', sentAt: new Date().toISOString(), leaseUntil: null, lastErrorCode: null });
    } catch (error) {
      const failure = planDeliveryFailure(error, data.delivery.attempts + 1);
      if (failure.removeSubscription) {
        await this.prisma.db.orm.public.PushSubscription.where({ id: data.subscription.id }).deleteFirst();
        await this.prisma.db.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({ status: 'FAILED', leaseUntil: null, lastErrorCode: failure.code });
        return;
      }
      await this.prisma.db.orm.public.PushNotificationDelivery.where({ id: deliveryId }).updateFirst({
        status: failure.retry ? 'PENDING' : 'FAILED',
        availableAt: failure.availableAt,
        leaseUntil: null,
        lastErrorCode: failure.code,
      });
      if (!failure.retry) this.logger.warn(`Push delivery ended with ${failure.code}.`);
    }
  }

  private payload(category: PushCategory, url: string) {
    const text: Record<PushCategory, string> = {
      TASK_ASSIGNED: 'Przypisano Ci nowe zadanie.',
      TASK_COMPLETED: 'Zadanie zostało ukończone.',
      REWARD_REDEEMED: 'Ktoś kupił Twoją nagrodę.',
      REWARD_APPROVED: 'Zakup nagrody został zatwierdzony.',
      REWARD_REJECTED: 'Zakup nagrody został odrzucony.',
    };
    return { title: 'HomeOps', body: text[category], url, icon: '/icons/homeops-192.png', badge: '/icons/homeops-192.png' };
  }

  private async validateEndpoint(endpoint: string) {
    let url: URL;
    try { url = new URL(endpoint); }
    catch { throw new BadRequestException('Adres usługi push jest nieprawidłowy.'); }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || !TRUSTED_PUSH_HOSTS.has(host) || url.pathname === '/' || url.username || url.password || url.port || url.hash || isIP(host)) {
      throw new BadRequestException('Adres usługi push nie jest obsługiwany.');
    }
    try {
      const addresses = await lookup(host, { all: true, verbatim: true });
      if (addresses.length === 0 || addresses.some((entry) => !isPublicIp(entry.address))) throw new Error('Non-public push host.');
    } catch {
      throw new BadRequestException('Nie można zweryfikować adresu usługi push.');
    }
  }

  private async cleanupOldEvents() {
    const cutoff = new Date(Date.now() - CLEANUP_RETENTION_MS).toISOString();
    await Promise.all([
      this.prisma.db.orm.public.PushNotificationOutbox
        .where({ status: 'SENT' })
        .where((event) => event.createdAt.lt(cutoff))
        .deleteAll(),
      this.prisma.db.orm.public.PushNotificationOutbox
        .where({ status: 'FAILED' })
        .where((event) => event.createdAt.lt(cutoff))
        .deleteAll(),
    ]);
  }

  private schedulePoll(delayMs: number) {
    if (!this.configured) return;
    if (this.poller) clearTimeout(this.poller);
    this.poller = setTimeout(() => {
      this.poller = undefined;
      const current = this.runPoll();
      this.pollInFlight = current;
      void current.finally(() => {
        if (this.pollInFlight === current) this.pollInFlight = undefined;
      });
    }, delayMs);
    this.poller.unref?.();
  }

  private async runPoll() {
    let processed = 0;
    let failed = false;
    try {
      processed = await this.drain();
    } catch {
      failed = true;
      this.logger.warn('Push queue polling failed.');
    }
    if (this.wakeRequested) {
      this.wakeRequested = false;
      this.pollDelayMs = MIN_POLL_INTERVAL_MS;
      this.schedulePoll(WAKE_DELAY_MS);
      return;
    }
    this.pollDelayMs = failed || processed > 0
      ? MIN_POLL_INTERVAL_MS
      : Math.min(MAX_POLL_INTERVAL_MS, this.pollDelayMs * 2);
    this.schedulePoll(this.pollDelayMs);
  }

  private wakeWorker() {
    if (!this.configured) return;
    this.pollDelayMs = MIN_POLL_INTERVAL_MS;
    if (this.pollInFlight) {
      this.wakeRequested = true;
      return;
    }
    this.schedulePoll(WAKE_DELAY_MS);
  }

  private isUniqueViolation(error: unknown) {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { code?: string; sqlState?: string; cause?: { code?: string }; message?: string };
    return [candidate.code, candidate.sqlState, candidate.cause?.code].includes('23505') || candidate.message?.includes('23505') === true;
  }
}
