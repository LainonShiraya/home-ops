import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClerkAuthService, type ClerkGateway } from './clerk-auth.service.js';

describe('ClerkAuthService', () => {
  const authenticateRequest = vi.fn();
  const previousIssuer = process.env.CLERK_ISSUER;
  const previousParties = process.env.CLERK_AUTHORIZED_PARTIES;
  let service: ClerkAuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLERK_ISSUER = 'https://sample.clerk.accounts.dev';
    process.env.CLERK_AUTHORIZED_PARTIES = 'http://localhost:5173';
    service = new ClerkAuthService({ authenticateRequest, users: { getUser: vi.fn() } } as unknown as ClerkGateway);
  });

  afterEach(() => {
    if (previousIssuer === undefined) delete process.env.CLERK_ISSUER; else process.env.CLERK_ISSUER = previousIssuer;
    if (previousParties === undefined) delete process.env.CLERK_AUTHORIZED_PARTIES; else process.env.CLERK_AUTHORIZED_PARTIES = previousParties;
  });

  it('accepts only authenticated tokens from the configured issuer and party', async () => {
    authenticateRequest.mockResolvedValue({
      status: 'signed-in', isAuthenticated: true,
      toAuth: () => ({ userId: 'user_clerk_1', sessionClaims: { iss: process.env.CLERK_ISSUER } }),
    });
    await expect(service.authenticate(new Request('http://localhost:3000/tasks'))).resolves.toBe('user_clerk_1');
    expect(authenticateRequest).toHaveBeenCalledWith(expect.any(Request), { authorizedParties: ['http://localhost:5173'] });
  });

  it('rejects expired or unsigned-in sessions', async () => {
    authenticateRequest.mockResolvedValue({ status: 'signed-out', isAuthenticated: false });
    await expect(service.authenticate(new Request('http://localhost:3000/tasks'))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects tokens signed by another issuer', async () => {
    authenticateRequest.mockResolvedValue({ status: 'signed-in', isAuthenticated: true, toAuth: () => ({ userId: 'user_clerk_1', sessionClaims: { iss: 'https://wrong.example' } }) });
    await expect(service.authenticate(new Request('http://localhost:3000/tasks'))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed when issuer or authorized parties are not configured', async () => {
    process.env.CLERK_ISSUER = '';
    await expect(service.authenticate(new Request('http://localhost:3000/tasks'))).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
