import { HttpException, HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from './auth.types.js';

type RateWindow = { count: number; resetAt: number };

const WINDOW_MS = 60_000;
const READ_LIMIT = 300;
const WRITE_LIMIT = 60;

@Injectable()
export class ActorRateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, RateWindow>();
  private requests = 0;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const actorId = request.user?.id;
    if (!actorId) return true;

    const now = Date.now();
    const read = request.method === 'GET' || request.method === 'HEAD';
    const limit = read ? READ_LIMIT : WRITE_LIMIT;
    const key = `${actorId}:${read ? 'read' : 'write'}`;
    const current = this.windows.get(key);
    const window = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + WINDOW_MS }
      : current;

    if (window.count >= limit) {
      const response = context.switchToHttp().getResponse<Response>();
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil((window.resetAt - now) / 1000))));
      throw new HttpException('Zbyt wiele żądań. Spróbuj ponownie za chwilę.', HttpStatus.TOO_MANY_REQUESTS);
    }

    window.count += 1;
    this.windows.set(key, window);
    this.requests += 1;
    if (this.requests % 100 === 0) {
      for (const [windowKey, value] of this.windows) {
        if (value.resetAt <= now) this.windows.delete(windowKey);
      }
    }
    return true;
  }
}
