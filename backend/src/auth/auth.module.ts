import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createClerkClient } from '@clerk/backend';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { ClerkAuthGuard } from './clerk-auth.guard.js';
import { CLERK_GATEWAY, ClerkAuthService } from './clerk-auth.service.js';
import { UserIdentityService } from './user-identity.service.js';
import { ActorRateLimitGuard } from './actor-rate-limit.guard.js';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [
    {
      provide: CLERK_GATEWAY,
      useFactory: () => {
        const secretKey = process.env.CLERK_SECRET_KEY?.trim();
        const publishableKey = process.env.CLERK_PUBLISHABLE_KEY?.trim();
        return secretKey && publishableKey
          ? createClerkClient({ secretKey, publishableKey })
          : null;
      },
    },
    ClerkAuthService,
    UserIdentityService,
    ActorRateLimitGuard,
    ClerkAuthGuard,
    { provide: APP_GUARD, useExisting: ClerkAuthGuard },
    { provide: APP_GUARD, useExisting: ActorRateLimitGuard },
  ],
  exports: [UserIdentityService],
})
export class AuthModule {}
