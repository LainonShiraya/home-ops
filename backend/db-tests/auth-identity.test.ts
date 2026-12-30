import { randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { Client } from 'pg';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UserIdentityService } from '../src/auth/user-identity.service.js';
import type { ClerkIdentityProfile } from '../src/auth/clerk-auth.service.js';

const client = new Client({ connectionString: process.env.PHASE1B1_TEST_DATABASE_URL! });
const prisma = new PrismaService();
const profiles = new Map<string, ClerkIdentityProfile>();
const clerk = { getIdentityProfile: async (id: string) => profiles.get(id)! };
const identities = new UserIdentityService(prisma, clerk as never);
const previousBootstrapEmails = process.env.CLERK_BOOTSTRAP_EMAILS;

async function addPendingInvitation(email: string, expiresAt = new Date(Date.now() + 60_000)) {
  const ownerId = randomUUID();
  const householdId = randomUUID();
  const invitationId = randomUUID();
  const createdAt = new Date(Math.min(Date.now(), expiresAt.getTime() - 1_000));
  await client.query('INSERT INTO "User" ("id","email","updatedAt") VALUES ($1,$2,now())', [ownerId, `${ownerId}@example.test`]);
  await client.query('INSERT INTO "Household" ("id","name","updatedAt") VALUES ($1,$2,now())', [householdId, `Invite ${householdId}`]);
  await client.query('INSERT INTO "HouseholdMember" ("id","householdId","userId","role","status","joinedAt") VALUES ($1,$2,$3,\'OWNER\',\'ACTIVE\',now())', [randomUUID(), householdId, ownerId]);
  await client.query(
    'INSERT INTO "HouseholdInvitation" ("id","householdId","email","tokenHash","status","createdById","createdAt","expiresAt") VALUES ($1,$2,$3,$4,\'PENDING\',$5,$6,$7)',
    [invitationId, householdId, email, randomUUID(), ownerId, createdAt.toISOString(), expiresAt.toISOString()],
  );
  return { ownerId, householdId, invitationId };
}

async function removeInvitationFixture(fixture: { ownerId: string; householdId: string; invitationId: string }) {
  await client.query('DELETE FROM "HouseholdInvitation" WHERE "id"=$1', [fixture.invitationId]);
  await client.query('DELETE FROM "HouseholdMember" WHERE "householdId"=$1', [fixture.householdId]);
  await client.query('DELETE FROM "Household" WHERE "id"=$1', [fixture.householdId]);
  await client.query('DELETE FROM "User" WHERE "id"=$1', [fixture.ownerId]);
}

describe('Clerk identity mapping on isolated PostgreSQL', () => {
  beforeAll(async () => { await client.connect(); });
  afterAll(async () => {
    if (previousBootstrapEmails === undefined) delete process.env.CLERK_BOOTSTRAP_EMAILS;
    else process.env.CLERK_BOOTSTRAP_EMAILS = previousBootstrapEmails;
    await client.end(); await prisma.db.close();
  });

  it('creates one internal user and settings row for a verified Clerk identity', async () => {
    const clerkId = `clerk_${randomUUID()}`; const email = `${randomUUID()}@example.test`;
    const previous = process.env.CLERK_BOOTSTRAP_EMAILS;
    process.env.CLERK_BOOTSTRAP_EMAILS = email;
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: 'Test User', username: null });
    try { const first = await identities.resolve(clerkId); const second = await identities.resolve(clerkId); expect(second.id).toBe(first.id); expect(first.clerkId).toBe(clerkId); const settings = await client.query('SELECT "notificationsMuted" FROM "UserSettings" WHERE "userId"=$1', [first.id]); expect(settings.rows).toEqual([{ notificationsMuted: false }]); }
    finally {
      profiles.delete(clerkId);
      await client.query('DELETE FROM "UserSettings" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "clerkId"=$1)', [clerkId]);
      await client.query('DELETE FROM "User" WHERE "clerkId"=$1', [clerkId]);
      if (previous === undefined) delete process.env.CLERK_BOOTSTRAP_EMAILS; else process.env.CLERK_BOOTSTRAP_EMAILS = previous;
    }
  });

  it('creates new identities only for a matching unexpired household invitation', async () => {
    const clerkId = `clerk_${randomUUID()}`; const email = `${randomUUID()}@example.test`;
    const invitation = await addPendingInvitation(email);
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: 'Invited User', username: null });
    try {
      const user = await identities.resolve(clerkId);
      expect(user.clerkId).toBe(clerkId);
    } finally {
      profiles.delete(clerkId);
      await client.query('DELETE FROM "UserSettings" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "clerkId"=$1)', [clerkId]);
      await client.query('DELETE FROM "User" WHERE "clerkId"=$1', [clerkId]);
      await removeInvitationFixture(invitation);
    }
  });

  it('rejects an uninvited new Clerk account without creating a local user', async () => {
    const clerkId = `clerk_${randomUUID()}`; const email = `${randomUUID()}@example.test`;
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: 'Uninvited User', username: null });
    try {
      await expect(identities.resolve(clerkId)).rejects.toBeInstanceOf(UnauthorizedException);
      const rows = await client.query('SELECT count(*)::int AS count FROM "User" WHERE "clerkId"=$1', [clerkId]);
      expect(rows.rows[0].count).toBe(0);
    } finally { profiles.delete(clerkId); }
  });

  it('does not provision an identity from an expired invitation', async () => {
    const clerkId = `clerk_${randomUUID()}`; const email = `${randomUUID()}@example.test`;
    const invitation = await addPendingInvitation(email, new Date(Date.now() - 60_000));
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: 'Expired Invite', username: null });
    try { await expect(identities.resolve(clerkId)).rejects.toBeInstanceOf(UnauthorizedException); }
    finally {
      profiles.delete(clerkId);
      await removeInvitationFixture(invitation);
    }
  });

  it('links only a verified matching email to an existing legacy user', async () => {
    const userId = randomUUID(); const email = `${randomUUID()}@example.test`; const clerkId = `clerk_${randomUUID()}`;
    await client.query('INSERT INTO "User" ("id","email","updatedAt") VALUES ($1,$2,now())', [userId, email]);
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: null, username: null });
    try { const linked = await identities.resolve(clerkId); expect(linked.id).toBe(userId); expect(linked.clerkId).toBe(clerkId); }
    finally { profiles.delete(clerkId); await client.query('DELETE FROM "UserSettings" WHERE "userId"=$1', [userId]); await client.query('DELETE FROM "User" WHERE "id"=$1', [userId]); }
  });

  it('rejects unverified identities and email collisions', async () => {
    const userId = randomUUID(); const email = `${randomUUID()}@example.test`; const clerkId = `clerk_${randomUUID()}`;
    await client.query('INSERT INTO "User" ("id","email","updatedAt") VALUES ($1,$2,now())', [userId, email]);
    profiles.set(clerkId, { clerkId, email, emailVerified: false, name: null, username: null });
    try { await expect(identities.resolve(clerkId)).rejects.toBeInstanceOf(UnauthorizedException); const row = await client.query('SELECT "clerkId" FROM "User" WHERE "id"=$1', [userId]); expect(row.rows[0].clerkId).toBeNull(); }
    finally { profiles.delete(clerkId); await client.query('DELETE FROM "User" WHERE "id"=$1', [userId]); }
  });
});
