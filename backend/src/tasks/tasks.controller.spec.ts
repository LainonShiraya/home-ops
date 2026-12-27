import { Test, TestingModule } from '@nestjs/testing';
import { TasksService } from './tasks.service.js';
import { TasksController } from './tasks.controller.js';
import { CreateTaskDto } from './dto/create-task.dto.js';

describe('TasksController', () => {
  let controller: TasksController;
  let tasksService: {
    findAll: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    tasksService = {
      findAll: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [{ provide: TasksService, useValue: tasksService }],
    }).compile();

    controller = module.get<TasksController>(TasksController);
  });

  it('returns tasks from the service', () => {
    const tasks = [{ id: 'task-1', title: 'Tidy up' }];
    tasksService.findAll.mockReturnValue(tasks);

    expect(controller.findAll()).toBe(tasks);
    expect(tasksService.findAll).toHaveBeenCalledOnce();
  });

  it('forwards task updates to the service', () => {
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
    tasksService.update.mockReturnValue(updatedTask);

    expect(controller.update('task-1', dto)).toBe(updatedTask);
    expect(tasksService.update).toHaveBeenCalledWith('task-1', dto);
  });

  it('forwards task deletion to the service', () => {
    tasksService.remove.mockReturnValue({ id: 'task-1' });

    expect(controller.remove('task-1')).toEqual({ id: 'task-1' });
    expect(tasksService.remove).toHaveBeenCalledWith('task-1');
  });
});
