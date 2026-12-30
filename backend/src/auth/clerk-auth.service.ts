import {
  Injectable,
  Inject,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createClerkClient, type ClerkClient, type User as ClerkUser } from '@clerk/backend';

export type ClerkIdentityProfile = {
  clerkId: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  username: string | null;
};

export type ClerkRequestAuth = {
  status: string;
  isAuthenticated: boolean;
  toAuth: () => {
    userId: string;
    sessionClaims: Record<string, unknown>;
  };
};

export type ClerkGateway = {
  authenticateRequest: ClerkClient['authenticateRequest'];
  users: Pick<ClerkClient['users'], 'getUser'>;
};

export const CLERK_GATEWAY = Symbol('CLERK_GATEWAY');

@Injectable()
export class ClerkAuthService {
  private readonly client: ClerkGateway | null;

  constructor(@Inject(CLERK_GATEWAY) client: ClerkGateway | null) {
    const secretKey = process.env.CLERK_SECRET_KEY?.trim();
    const publishableKey = process.env.CLERK_PUBLISHABLE_KEY?.trim();
    this.client = client ?? (secretKey && publishableKey
      ? createClerkClient({ secretKey, publishableKey })
      : null);
  }

  async authenticate(request: Request): Promise<string> {
    const client = this.requireClient();
    const issuer = process.env.CLERK_ISSUER?.trim();
    const authorizedParties = (process.env.CLERK_AUTHORIZED_PARTIES ?? '')
      .split(',')
      .map((party) => party.trim())
      .filter(Boolean);
    const audience = (process.env.CLERK_JWT_AUDIENCE ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!issuer || authorizedParties.length === 0) {
      throw new ServiceUnavailableException('Clerk issuer and authorized parties must be configured.');
    }

    try {
      const state = await client.authenticateRequest(request, {
        authorizedParties,
        ...(audience.length > 0 ? { audience } : {}),
      });
      if (!state.isAuthenticated || state.status !== 'signed-in') {
        throw new UnauthorizedException('The Clerk session token is invalid or expired.');
      }
      const auth = state.toAuth();
      if (auth.sessionClaims.iss !== issuer) {
        throw new UnauthorizedException('The Clerk token issuer is not accepted.');
      }
      if (!auth.userId) throw new UnauthorizedException();
      return auth.userId;
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ServiceUnavailableException) throw error;
      throw new UnauthorizedException('The Clerk session token is invalid or expired.');
    }
  }

  async getIdentityProfile(clerkId: string): Promise<ClerkIdentityProfile> {
    const user = await this.requireClient().users.getUser(clerkId);
    const profile = this.toProfile(user);
    if (!profile.email || !profile.emailVerified) {
      throw new UnauthorizedException('A verified primary Clerk email address is required.');
    }
    return profile;
  }

  private requireClient(): ClerkGateway {
    if (!this.client) {
      throw new ServiceUnavailableException(
        'Clerk is not configured. Set CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY.',
      );
    }
    return this.client;
  }

  private toProfile(user: ClerkUser): ClerkIdentityProfile {
    const primaryEmail = user.emailAddresses.find(
      (email) => email.id === user.primaryEmailAddressId,
    )?.emailAddress;
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
    return {
      clerkId: user.id,
      email: primaryEmail?.trim().toLowerCase() ?? '',
      emailVerified: user.emailAddresses.find(
        (email) => email.id === user.primaryEmailAddressId,
      )?.verification?.status === 'verified',
      name: name || null,
      username: user.username?.trim() || null,
    };
  }
}
