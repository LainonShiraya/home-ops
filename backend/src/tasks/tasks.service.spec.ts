import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { TasksService } from './tasks.service.js';
import { CreateTaskDto } from './dto/create-task.dto.js';

describe('TasksService', () => {
  let service: TasksService;
  let taskCollection: {
    all: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
  };
  let filteredTask: {
    updateFirst: ReturnType<typeof vi.fn>;
    deleteFirst: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    filteredTask = {
      updateFirst: vi.fn(),
      deleteFirst: vi.fn(),
    };
    taskCollection = {
      all: vi.fn(),
      create: vi.fn(),
      where: vi.fn().mockReturnValue(filteredTask),
    };
    const prismaService = {
      db: { orm: { public: { Task: taskCollection } } },
    } as unknown as PrismaService;

    const module: TestingModule = await Test.createTestingModule({
      providers: [TasksService, { provide: PrismaService, useValue: prismaService }],
    }).compile();

    service = module.get<TasksService>(TasksService);
  });

  it('returns all tasks from the collection', () => {
    const tasks = [{ id: 'task-1', title: 'Tidy up' }];
    taskCollection.all.mockReturnValue(tasks);

    expect(service.findAll()).toBe(tasks);
    expect(taskCollection.all).toHaveBeenCalledOnce();
  });

  it('creates a task with a generated id', () => {
    const dto = {
      householdId: 'household-1',
      title: 'Tidy up',
      category: 'CHORES',
      priority: 'MEDIUM' as const,
      repetition: 'NONE' as const,
      dueDate: '2026-12-31T12:00:00.000Z',
      assigneeId: 'user-1',
      createdBy: 'user-2',
    };
    const createdTask = { ...dto, id: 'generated-id' };
    taskCollection.create.mockReturnValue(createdTask);

    expect(service.create(dto)).toBe(createdTask);
    expect(taskCollection.create).toHaveBeenCalledWith({ ...dto, id: expect.any(String) });
  });

  it('updates the task matching the requested id', () => {
    const dto: CreateTaskDto = {
      householdId: 'household-1',
      title: 'Put away books',
      category: 'CHORES',
      priority: 'MEDIUM',
      repetition: 'NONE',
      dueDate: '2026-12-31T12:00:00.000Z',
      assigneeId: 'user-1',
      createdBy: 'user-2',
    };
    const updatedTask = { id: 'task-1', ...dto };
    filteredTask.updateFirst.mockReturnValue(updatedTask);

    expect(service.update('task-1', dto)).toBe(updatedTask);
    expect(taskCollection.where).toHaveBeenCalledWith({ id: 'task-1' });
    expect(filteredTask.updateFirst).toHaveBeenCalledWith(dto);
  });

  it('deletes the task matching the requested id', () => {
    const deletedTask = { id: 'task-1' };
    filteredTask.deleteFirst.mockReturnValue(deletedTask);

    expect(service.remove('task-1')).toBe(deletedTask);
    expect(taskCollection.where).toHaveBeenCalledWith({ id: 'task-1' });
    expect(filteredTask.deleteFirst).toHaveBeenCalledOnce();
  });
});
