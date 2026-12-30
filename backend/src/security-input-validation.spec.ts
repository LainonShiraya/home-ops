import { validate } from 'class-validator';
import { CreateInvitationDto } from './households/dto/create-invitation.dto.js';
import { CreateRewardDto } from './rewards/dto/create-reward.dto.js';
import { CreateTaskDto } from './tasks/dto/create-task.dto.js';

describe('security-sensitive API input bounds', () => {
  it('rejects task assignment arrays larger than the supported household size', async () => {
    const dto = Object.assign(new CreateTaskDto(), {
      householdId: 'household-1',
      title: 'Task',
      category: 'Home',
      priority: 'LOW',
      assigneeIds: Array.from({ length: 51 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`),
    });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('assigneeIds');
  });

  it('rejects point costs outside the PostgreSQL integer range', async () => {
    const reward = Object.assign(new CreateRewardDto(), {
      householdId: 'household-1',
      title: 'Reward',
      cost: 2_147_483_648,
    });
    const errors = await validate(reward);
    expect(errors.map((error) => error.property)).toContain('cost');

    const task = Object.assign(new CreateTaskDto(), {
      householdId: 'household-1',
      title: 'Task',
      category: 'Home',
      priority: 'LOW',
      assigneeId: '00000000-0000-4000-8000-000000000001',
      pointsAwarded: 2_147_483_648,
    });
    const taskErrors = await validate(task);
    expect(taskErrors.map((error) => error.property)).toContain('pointsAwarded');
  });

  it('caps invitation email length and user-controlled display text', async () => {
    const invitation = Object.assign(new CreateInvitationDto(), { email: `${'a'.repeat(310)}@example.test` });
    expect((await validate(invitation)).map((error) => error.property)).toContain('email');

    const task = Object.assign(new CreateTaskDto(), {
      householdId: 'household-1',
      title: 't'.repeat(201),
      category: 'Home',
      priority: 'LOW',
      assigneeId: '00000000-0000-4000-8000-000000000001',
    });
    expect((await validate(task)).map((error) => error.property)).toContain('title');
  });
});
