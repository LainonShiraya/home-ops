import { TaskRecurrenceService } from './task-recurrence.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('TaskRecurrenceService scheduling scans', () => {
  it('only loads active fixed-schedule series for background synchronization', async () => {
    const where = vi.fn(() => ({ all: vi.fn().mockResolvedValue([]) }));
    const prisma = { db: { orm: { public: { TaskSeries: { where } } } } } as unknown as PrismaService;
    const service = new TaskRecurrenceService(prisma);

    await service.syncAll();
    await service.syncHousehold('household-1');

    expect(where).toHaveBeenNthCalledWith(1, { active: true, mode: 'FIXED_SCHEDULE' });
    expect(where).toHaveBeenNthCalledWith(2, { householdId: 'household-1', active: true, mode: 'FIXED_SCHEDULE' });
  });
});
