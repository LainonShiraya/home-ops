import { Test } from '@nestjs/testing';
import { CreateRewardDto } from './dto/create-reward.dto.js';
import { RewardsController } from './rewards.controller.js';
import { RewardsService } from './rewards.service.js';

describe('RewardsController', () => {
  let controller: RewardsController;
  let service: {
    findAll: ReturnType<typeof vi.fn>;
    findRedemptions: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    archive: ReturnType<typeof vi.fn>;
    redeem: ReturnType<typeof vi.fn>;
    approve: ReturnType<typeof vi.fn>;
    reject: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      findAll: vi.fn(),
      findRedemptions: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      archive: vi.fn(),
      redeem: vi.fn(),
      approve: vi.fn(),
      reject: vi.fn(),
      cancel: vi.fn(),
    };
    const module = await Test.createTestingModule({
      controllers: [RewardsController],
      providers: [{ provide: RewardsService, useValue: service }],
    }).compile();
    controller = module.get(RewardsController);
  });

  it('scopes reward listing through the trusted actor and household', () => {
    const rows = [{ id: 'reward-1' }];
    service.findAll.mockReturnValue(rows);
    expect(controller.findAll('household-1', 'user-1')).toBe(rows);
    expect(service.findAll).toHaveBeenCalledWith('household-1', 'user-1');
  });

  it('does not accept a creator identity in the reward DTO', () => {
    const dto: CreateRewardDto = {
      householdId: 'household-1',
      title: 'Movie night',
      cost: 15,
    };
    controller.create(dto, 'trusted-user');
    expect(service.create).toHaveBeenCalledWith(dto, 'trusted-user');
  });

  it('forwards idempotency and actor context to redemption operations', () => {
    const key = '84b365e4-591f-4d58-ae7e-cb25b7f4bf53';
    controller.redeem('reward-1', key, 'requester-1');
    controller.approve('redemption-1', 'admin-1');
    controller.reject('redemption-2', 'admin-1');
    controller.cancel('redemption-3', 'requester-1');
    expect(service.redeem).toHaveBeenCalledWith('reward-1', 'requester-1', key);
    expect(service.approve).toHaveBeenCalledWith('redemption-1', 'admin-1');
    expect(service.reject).toHaveBeenCalledWith('redemption-2', 'admin-1');
    expect(service.cancel).toHaveBeenCalledWith('redemption-3', 'requester-1');
  });
});
