import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthenticatedRequest } from './auth.types.js';
import { ClerkAuthService } from './clerk-auth.service.js';
import { UserIdentityService } from './user-identity.service.js';
import { IS_PUBLIC_ROUTE } from './public.decorator.js';

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly clerk: ClerkAuthService,
    private readonly identities: UserIdentityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest & Request>();
    const authorization = request.header('authorization');
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
      throw new UnauthorizedException('A Clerk Bearer token is required.');
    }

    const host = request.get('host');
    if (!host) throw new UnauthorizedException();
    const headers = new Headers({ authorization });
    const origin = request.header('origin');
    if (origin) headers.set('origin', origin);
    const webRequest = new Request(`${request.protocol}://${host}${request.originalUrl}`, {
      method: 'GET',
      headers,
    });
    const clerkId = await this.clerk.authenticate(webRequest);
    const user = await this.identities.resolve(clerkId);
    request.user = { id: user.id, clerkId };
    return true;
  }
}
