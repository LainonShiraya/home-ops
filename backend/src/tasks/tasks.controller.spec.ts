import { Test } from '@nestjs/testing';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';

describe('TasksController', () => {
  let controller: TasksController;
  let tasksService: {
    findAll: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    complete: ReturnType<typeof vi.fn>;
    reopen: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    tasksService = {
      findAll: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      complete: vi.fn(),
      reopen: vi.fn(),
    };
    const module = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [{ provide: TasksService, useValue: tasksService }],
    }).compile();
    controller = module.get(TasksController);
  });

  it('passes the authenticated actor and household scope to the list operation', () => {
    const tasks = [{ id: 'task-1' }];
    tasksService.findAll.mockReturnValue(tasks);
    expect(controller.findAll('home-1', 'user-1')).toBe(tasks);
    expect(tasksService.findAll).toHaveBeenCalledWith('home-1', 'user-1');
  });

  it('uses the trusted actor as task creator instead of accepting a creator id in the DTO', () => {
    const dto: CreateTaskDto = {
      householdId: 'home-1',
      title: 'Tidy up',
      category: 'CHORES',
      priority: 'MEDIUM',
      repetition: 'NONE',
      dueDate: '2026-12-31T12:00:00.000Z',
      assigneeId: 'user-1',
      pointsAwarded: 10,
    };
    controller.create(dto, 'user-2');
    expect(tasksService.create).toHaveBeenCalledWith(dto, 'user-2');
  });

  it('forwards idempotency keys and trusted actor for completion and reopening', () => {
    const key = '84b365e4-591f-4d58-ae7e-cb25b7f4bf53';
    controller.complete('task-1', key, 'user-1');
    controller.reopen('task-1', key, 'user-1');
    expect(tasksService.complete).toHaveBeenCalledWith('task-1', 'user-1', key);
    expect(tasksService.reopen).toHaveBeenCalledWith('task-1', 'user-1', key);
  });
});
