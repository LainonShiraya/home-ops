import { HttpException, HttpStatus, type ExecutionContext } from '@nestjs/common';
import { ActorRateLimitGuard } from './actor-rate-limit.guard.js';

describe('ActorRateLimitGuard', () => {
  it('limits authenticated write bursts and returns a retry delay', () => {
    const guard = new ActorRateLimitGuard();
    const setHeader = vi.fn();
    const request = { method: 'POST', user: { id: 'actor-1', clerkId: 'clerk-1' } };
    const context = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader }) }) } as unknown as ExecutionContext;

    for (let index = 0; index < 60; index += 1) expect(guard.canActivate(context)).toBe(true);
    let thrown: unknown;
    try { guard.canActivate(context); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60');
  });

  it('does not rate-limit public requests that have no authenticated actor', () => {
    const guard = new ActorRateLimitGuard();
    const context = {
      switchToHttp: () => ({ getRequest: () => ({ method: 'GET' }) }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(context)).toBe(true);
  });
});
