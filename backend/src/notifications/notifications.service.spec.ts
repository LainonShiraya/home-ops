import { BadRequestException } from '@nestjs/common';
import { NotificationsService, isPublicIp, planDeliveryFailure, subscriptionBelongsTo } from './notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let preference: Record<string, unknown> | null;
  let membership: Record<string, unknown> | null;
  let createdOutbox: ReturnType<typeof vi.fn>;
  let createdInApp: ReturnType<typeof vi.fn>;
  let createdSubscription: ReturnType<typeof vi.fn>;
  let updatedSubscription: ReturnType<typeof vi.fn>;
  let deletedSubscription: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    preference = null;
    membership = { id: 'membership-1', status: 'ACTIVE' };
    createdOutbox = vi.fn().mockResolvedValue(undefined);
    createdInApp = vi.fn().mockResolvedValue(true);
    createdSubscription = vi.fn().mockResolvedValue(undefined);
    updatedSubscription = vi.fn().mockResolvedValue(undefined);
    deletedSubscription = vi.fn().mockResolvedValue(undefined);
    const preferenceModel = { where: vi.fn(() => ({ first: vi.fn().mockImplementation(async () => preference) })) };
    const membershipModel = { where: vi.fn(() => ({ first: vi.fn().mockImplementation(async () => membership) })) };
    const outboxModel = { create: createdOutbox };
    const subscriptionModel = {
      where: vi.fn((query: Record<string, string>) => ({
        first: vi.fn().mockImplementation(async () => query.endpoint === 'https://fcm.googleapis.com/fcm/send/opaque' && (!query.userId || query.userId === 'old-user') ? { id: 'sub-existing', userId: 'old-user', endpoint: query.endpoint, disabledAt: null } : null),
        updateFirst: updatedSubscription,
        deleteFirst: deletedSubscription,
      })),
      create: createdSubscription,
    };
    const prisma = { db: { orm: { public: {
      PushNotificationPreference: preferenceModel,
      HouseholdMember: membershipModel,
      PushNotificationOutbox: outboxModel,
      PushSubscription: subscriptionModel,
    } } } } as unknown as PrismaService;
    service = new NotificationsService(prisma, { createForEvent: createdInApp } as never);
    (service as unknown as { configured: boolean }).configured = true;
    vi.spyOn(service as unknown as { validateEndpoint: (endpoint: string) => Promise<void> }, 'validateEndpoint').mockResolvedValue(undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('defaults every preference to opted out', async () => {
    await expect(service.getPreferences('user-1')).resolves.toEqual({
      enabled: false,
      taskAssigned: false,
      taskCompleted: false,
      rewardRedeemed: false,
      rewardApproved: false,
      rewardRejected: false,
    });
  });

  it('enqueues only for an active recipient with global and category opt-in', async () => {
    preference = { enabled: true, taskAssigned: false, taskCompleted: true, rewardRedeemed: false, rewardApproved: false, rewardRejected: false };
    await service.enqueue({ public: { PushNotificationPreference: { where: () => ({ first: async () => preference }) }, HouseholdMember: { where: () => ({ first: async () => membership }) }, PushNotificationOutbox: { create: createdOutbox } } } as never, 'completion:1', 'TASK_COMPLETED', 'house-1', 'recipient-1', 'actor-1');
    expect(createdOutbox).toHaveBeenCalledWith(expect.objectContaining({
      eventKey: 'completion:1:recipient-1', category: 'TASK_COMPLETED', recipientUserId: 'recipient-1',
      householdId: 'house-1', navigationPath: '/tasks', status: 'PENDING',
    }));
  });

  it('keeps in-app creation independent of Web Push preferences and VAPID', async () => {
    preference = { enabled: true, taskAssigned: true, taskCompleted: false };
    const orm = { public: {
      PushNotificationPreference: { where: () => ({ first: async () => preference }) },
      PushNotificationOutbox: { create: createdOutbox },
    } };
    (service as unknown as { configured: boolean }).configured = false;
    await service.enqueue(orm as never, 'event-1', 'TASK_COMPLETED', 'house-1', 'recipient-1', 'actor-1');
    expect(createdInApp).toHaveBeenCalledWith(orm, 'event-1', 'TASK_COMPLETED', 'house-1', 'recipient-1', 'actor-1');
    expect(createdOutbox).not.toHaveBeenCalled();
  });

  it('supports multiple devices and transfers an endpoint only after authenticated registration', async () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/opaque';
    const p256dh = Buffer.from([4, ...Array.from({ length: 64 }, () => 1)]).toString('base64url');
    const auth = Buffer.alloc(16, 2).toString('base64url');
    await service.registerSubscription('user-1', endpoint, p256dh, auth);
    await expect(service.registerSubscription('user-1', 'https://fcm.googleapis.com/fcm/send/second', p256dh, auth)).resolves.toEqual({ active: true });
    expect(updatedSubscription).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', p256dh, auth, disabledAt: null }));
    expect(createdSubscription).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', endpoint: 'https://fcm.googleapis.com/fcm/send/second' }));
  });

  it('rejects private, insecure, and untrusted endpoints and deletes only an owned endpoint', async () => {
    vi.restoreAllMocks();
    await expect(service.registerSubscription('user-1', 'https://127.0.0.1/push', 'key', 'auth'))
      .rejects.toBeInstanceOf(BadRequestException);
    await service.removeSubscription('new-user', 'https://fcm.googleapis.com/fcm/send/opaque');
    expect(deletedSubscription).not.toHaveBeenCalled();
  });

  it('recognizes private and public network address ranges', () => {
    expect(isPublicIp('127.0.0.1')).toBe(false);
    expect(isPublicIp('10.2.3.4')).toBe(false);
    expect(isPublicIp('192.168.1.1')).toBe(false);
    expect(isPublicIp('8.8.8.8')).toBe(true);
    expect(isPublicIp('2606:4700:4700::1111')).toBe(true);
    expect(isPublicIp('fd00::1')).toBe(false);
  });

  it('backs off transient failures, stops after five attempts, and removes expired endpoints', () => {
    const now = Date.UTC(2026, 11, 30);
    expect(planDeliveryFailure({ statusCode: 503 }, 1, now)).toEqual({
      code: 'HTTP_503', removeSubscription: false, retry: true, availableAt: new Date(now + 30_000).toISOString(),
    });
    expect(planDeliveryFailure({ statusCode: 503 }, 5, now).retry).toBe(false);
    expect(planDeliveryFailure({ statusCode: 410 }, 1, now)).toMatchObject({
      code: 'HTTP_410', removeSubscription: true, retry: false,
    });
  });

  it('refuses queued deliveries after a browser endpoint is reassigned to another account', () => {
    expect(subscriptionBelongsTo('old-user', 'new-user')).toBe(false);
    expect(subscriptionBelongsTo('current-user', 'current-user')).toBe(true);
  });
});
