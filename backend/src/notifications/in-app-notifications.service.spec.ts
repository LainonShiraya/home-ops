import { InAppNotificationsService } from './in-app-notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('InAppNotificationsService', () => {
  it('creates each supported event once for an active, different recipient', async () => {
    const rows: Array<Record<string, unknown>> = [];
    const create = vi.fn(async (row: Record<string, unknown>) => {
      rows.push({ createdAt: new Date().toISOString(), ...row });
      return row;
    });
    const notification = {
      where: (filter: Record<string, unknown>) => ({ first: async () => rows.find((row) => row.eventKey === filter.eventKey) ?? null }),
      create,
    };
    const membership = { where: () => ({ first: async () => ({ id: 'active-membership' }) }) };
    const prisma = { db: { orm: { public: { Notification: notification, HouseholdMember: membership } } } } as unknown as PrismaService;
    const service = new InAppNotificationsService(prisma);
    const events = [
      'TASK_ASSIGNED', 'TASK_COMPLETED', 'REWARD_REDEEMED', 'REWARD_APPROVED', 'REWARD_REJECTED',
    ] as const;

    for (const [index, category] of events.entries()) {
      await expect(service.createForEvent(prisma.db.orm, `event-${index}`, category, 'household-1', 'recipient-1', 'actor-1')).resolves.toBe(true);
    }
    await expect(service.createForEvent(prisma.db.orm, 'event-0', 'TASK_ASSIGNED', 'household-1', 'recipient-1', 'actor-1')).resolves.toBe(false);

    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((row) => row.category))).toEqual(new Set(events));
    expect(create).toHaveBeenCalledTimes(5);
  });

  it('does not create self notifications or notifications for inactive recipients', async () => {
    const create = vi.fn();
    const membership = { where: () => ({ first: async () => null }) };
    const notification = { where: () => ({ first: async () => null }), create };
    const prisma = { db: { orm: { public: { Notification: notification, HouseholdMember: membership } } } } as unknown as PrismaService;
    const service = new InAppNotificationsService(prisma);

    await expect(service.createForEvent(prisma.db.orm, 'self', 'TASK_ASSIGNED', 'household-1', 'actor-1', 'actor-1')).resolves.toBe(false);
    await expect(service.createForEvent(prisma.db.orm, 'inactive', 'TASK_ASSIGNED', 'household-1', 'recipient-1', 'actor-1')).resolves.toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('purges expired notifications with one server-side delete', async () => {
    const deleteAll = vi.fn().mockResolvedValue(0);
    const where = vi.fn(() => ({ deleteAll }));
    const prisma = { db: { orm: { public: { Notification: { where } } } } } as unknown as PrismaService;
    const service = new InAppNotificationsService(prisma);

    await (service as unknown as { purgeExpired: () => Promise<void> }).purgeExpired();

    expect(where).toHaveBeenCalledOnce();
    expect(deleteAll).toHaveBeenCalledOnce();
  });
});
