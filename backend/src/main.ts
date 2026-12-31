import { NestFactory } from '@nestjs/core';
import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import serveStatic from 'serve-static';
import { existsSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';

const production = process.env.NODE_ENV === 'production';

function productionClerkOrigin(): string {
  const issuer = process.env.CLERK_ISSUER?.trim();
  if (!issuer) throw new Error('CLERK_ISSUER is required in production.');
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    throw new Error('CLERK_ISSUER must be a valid HTTPS URL in production.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('CLERK_ISSUER must be a valid HTTPS URL in production.');
  }
  return url.origin;
}

function makeContentSecurityPolicy(clerkOrigin: string): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    `form-action 'self' https://accounts.google.com ${clerkOrigin}`,
    `script-src 'self' ${clerkOrigin} https://challenges.cloudflare.com https://*.protect.clerk.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://img.clerk.com",
    `connect-src 'self' ${clerkOrigin} https://*.protect.clerk.com:* https://clerk-telemetry.com https://*.clerk-telemetry.com`,
    "font-src 'self' data:",
    `frame-src 'self' ${clerkOrigin} https://accounts.google.com https://challenges.cloudflare.com https://*.protect.clerk.com`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join('; ');
}

function installRailwayApiRateLimit(app: NestExpressApplication): void {
  const windows = new Map<string, { startedAt: number; count: number }>();
  const windowMs = 60_000;
  const requestLimit = 600;
  const maxTrackedIps = 10_000;
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!request.path.startsWith('/api/') && request.path !== '/api') return next();
    const rawIp = request.get('x-real-ip')?.trim() || request.socket.remoteAddress || 'unknown';
    const ip = rawIp.slice(0, 64);
    const now = Date.now();
    let entry = windows.get(ip);
    if (!entry || now - entry.startedAt >= windowMs) {
      entry = { startedAt: now, count: 0 };
      windows.delete(ip);
      windows.set(ip, entry);
    }
    entry.count += 1;
    if (windows.size > maxTrackedIps) windows.delete(windows.keys().next().value!);
    if (entry.count > requestLimit) {
      response.setHeader('Retry-After', String(Math.ceil((entry.startedAt + windowMs - now) / 1000)));
      return response.status(429).json({ message: 'Zbyt wiele żądań. Spróbuj ponownie za chwilę.' });
    }
    next();
  });
}

async function bootstrap() {
  if (production) {
    for (const name of ['CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY', 'CLERK_AUTHORIZED_PARTIES']) {
      if (!process.env[name]?.trim()) throw new Error(`${name} is required in production.`);
    }
  }
  const contentSecurityPolicy = production
    ? makeContentSecurityPolicy(productionClerkOrigin())
    : undefined;
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableShutdownHooks();
  app.useBodyParser('json', { limit: '32kb' });
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (production) {
      response.setHeader('Strict-Transport-Security', 'max-age=31536000');
      response.setHeader('Content-Security-Policy', contentSecurityPolicy!);
    }
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  const allowedOrigins = (process.env.FRONTEND_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
  });
  if (production) {
    app.setGlobalPrefix('api', { exclude: [{ path: 'health', method: RequestMethod.GET }] });
    installRailwayApiRateLimit(app);

    const frontendDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist');
    const indexPath = resolve(frontendDist, 'index.html');
    if (!existsSync(indexPath)) throw new Error(`Production frontend was not found at ${frontendDist}.`);
    app.use(serveStatic(frontendDist, {
      index: false,
      fallthrough: true,
      setHeaders(response: Response, path: string) {
        response.setHeader('Cache-Control', /[\\/]assets[\\/].+-[A-Za-z0-9_-]{8,}\./.test(path)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache');
      },
    }));
    app.use((request: Request, response: Response, next: NextFunction) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') return next();
      if (request.path === '/health' || request.path === '/api' || request.path.startsWith('/api/')) return next();
      if (extname(request.path)) return next();
      if (!request.accepts('html')) return next();
      response.setHeader('Cache-Control', 'no-cache');
      return response.sendFile(indexPath);
    });
  }
  const port = Number(process.env.PORT ?? 3000);
  const lanHost = process.env.HOMEOPS_LAN_HOST?.trim();
  if (production) await app.listen(port, '0.0.0.0');
  else if (lanHost) await app.listen(port, lanHost);
  else await app.listen(port);
}
await bootstrap();
