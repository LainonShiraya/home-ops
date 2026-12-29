import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { Client } from 'pg';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UserIdentityService } from '../src/auth/user-identity.service.js';
import type { ClerkIdentityProfile } from '../src/auth/clerk-auth.service.js';

const client = new Client({ connectionString: process.env.PHASE1B1_TEST_DATABASE_URL! });
const prisma = new PrismaService();
const profiles = new Map<string, ClerkIdentityProfile>();
const clerk = { getIdentityProfile: async (id: string) => profiles.get(id)! };
const identities = new UserIdentityService(prisma, clerk as never);

describe('Clerk identity mapping on isolated PostgreSQL', () => {
  beforeAll(async () => { await client.connect(); });
  afterAll(async () => { await client.end(); await prisma.db.close(); });

  it('creates one internal user and settings row for a verified Clerk identity', async () => {
    const clerkId = `clerk_${randomUUID()}`; const email = `${randomUUID()}@example.test`;
    profiles.set(clerkId, { clerkId, email, emailVerified: true, name: 'Test User', username: null });
    try { const first = await identities.resolve(clerkId); const second = await identities.resolve(clerkId); expect(second.id).toBe(first.id); expect(first.clerkId).toBe(clerkId); const settings = await client.query('SELECT "notificationsMuted" FROM "UserSettings" WHERE "userId"=$1', [first.id]); expect(settings.rows).toEqual([{ notificationsMuted: false }]); }
    finally { profiles.delete(clerkId); await client.query('DELETE FROM "UserSettings" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "clerkId"=$1)', [clerkId]); await client.query('DELETE FROM "User" WHERE "clerkId"=$1', [clerkId]); }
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
    try { await expect(identities.resolve(clerkId)).rejects.toBeInstanceOf(ConflictException); const row = await client.query('SELECT "clerkId" FROM "User" WHERE "id"=$1', [userId]); expect(row.rows[0].clerkId).toBeNull(); }
    finally { profiles.delete(clerkId); await client.query('DELETE FROM "User" WHERE "id"=$1', [userId]); }
  });
});
