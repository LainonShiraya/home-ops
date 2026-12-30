import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { PointsLedgerService } from '../points/points-ledger.service.js';
import { TasksService } from './tasks.service.js';
import { TaskRecurrenceService } from './task-recurrence.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

describe('TasksService', () => {
  let service: TasksService;

  beforeEach(async () => {
    const activeMember = { role: 'MEMBER', status: 'ACTIVE' };
    const task = { id: 'task-1', householdId: 'home-1' };
    const taskCollection = {
      where: vi.fn().mockReturnValue({ all: vi.fn().mockResolvedValue([task]) }),
    };
    const emptyCollection = {
      where: vi.fn().mockReturnValue({ all: vi.fn().mockResolvedValue([]) }),
    };
    const memberList = {
      where: vi.fn().mockReturnValue({
        include: vi.fn().mockReturnValue({ all: vi.fn().mockResolvedValue([{ userId: 'user-1', status: 'ACTIVE', user: { name: 'User', username: null, email: 'user@example.test' } }]) }),
        forUpdate: () => ({ first: vi.fn().mockResolvedValue(activeMember) }),
      }),
    };
    const prismaService = {
      db: {
        orm: { public: { Task: taskCollection, TaskAssignment: emptyCollection, TaskChecklistItem: emptyCollection, TaskCompletion: emptyCollection, TaskCompletionAward: emptyCollection, HouseholdMember: memberList, TaskSeries: emptyCollection } },
      },
    } as unknown as PrismaService;
    const pointsLedger = {
      record: vi.fn(),
      creditBalance: vi.fn(),
      debitBalance: vi.fn(),
    } as unknown as PointsLedgerService;
    const module = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: PrismaService, useValue: prismaService },
        { provide: PointsLedgerService, useValue: pointsLedger },
        { provide: TaskRecurrenceService, useValue: { syncHousehold: vi.fn() } },
        { provide: NotificationsService, useValue: { enqueue: vi.fn() } },
      ],
    }).compile();
    service = module.get(TasksService);
  });

  it('scopes task listing to the requested household after checking membership', async () => {
    await expect(service.findAll('home-1', 'user-1')).resolves.toEqual([
      { id: 'task-1', householdId: 'home-1', recurrence: null, assigneeIds: [], assignees: [], completion: null, checklistItems: [] },
    ]);
  });

  it('rejects task listing when the actor is not an active household member', async () => {
    const prismaService = {
      db: {
        orm: {
          public: {
            HouseholdMember: { where: () => ({ forUpdate: () => ({ first: async () => null }) }) },
          },
        },
      },
    } as unknown as PrismaService;
    const isolated = new TasksService(prismaService, { } as PointsLedgerService, { syncHousehold: vi.fn() } as unknown as TaskRecurrenceService, { enqueue: vi.fn() } as unknown as NotificationsService);

    await expect(isolated.findAll('home-1', 'outsider')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects oversized assignment lists before starting a database transaction', async () => {
    const dto = {
      householdId: 'home-1',
      title: 'Task',
      category: 'Home',
      priority: 'LOW',
      assigneeIds: Array.from({ length: 51 }, (_, index) => `user-${index}`),
    } as unknown as import('./dto/create-task.dto.js').CreateTaskDto;

    await expect(service.create(dto, 'user-1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
