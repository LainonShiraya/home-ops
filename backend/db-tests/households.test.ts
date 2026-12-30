import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Client } from 'pg';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { HouseholdsService } from '../src/households/households.service.js';

const client = new Client({ connectionString: process.env.PHASE1B1_TEST_DATABASE_URL! });
const prisma = new PrismaService();
const profileEmail = new Map<string, string>();
const identities = {
  syncFromClerk: async (clerkId: string) => ({ email: profileEmail.get(clerkId)! }),
  isBootstrapAccount: async (userId: string) => {
    const user = await client.query('SELECT "email" FROM "User" WHERE "id"=$1', [userId]);
    const allowed = (process.env.CLERK_BOOTSTRAP_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase());
    return allowed.includes(String(user.rows[0]?.email ?? '').toLowerCase());
  },
};
const households = new HouseholdsService(prisma, identities as never);
const originalFrontendOrigin = process.env.FRONTEND_ORIGIN;
const originalBootstrapEmails = process.env.CLERK_BOOTSTRAP_EMAILS;

type Fixture = { householdId: string; ownerId: string; inviteeId: string; outsiderId: string; ids: string[] };
async function fixture() {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const [ownerId, inviteeId, outsiderId] = ids;
  const householdId = randomUUID();
  await client.query('INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1,$2,now()),($3,$4,now()),($5,$6,now())', [ownerId, `${ownerId}@example.test`, inviteeId, `${inviteeId}@example.test`, outsiderId, `${outsiderId}@example.test`]);
  await client.query('INSERT INTO "Household" ("id","name","updatedAt") VALUES ($1,$2,now())', [householdId, `Invite test ${householdId}`]);
  await client.query('INSERT INTO "HouseholdMember" ("id","householdId","userId","role","status","joinedAt") VALUES ($1,$2,$3,\'OWNER\',\'ACTIVE\',now())', [randomUUID(), householdId, ownerId]);
  return { householdId, ownerId, inviteeId, outsiderId, ids } satisfies Fixture;
}
async function cleanup(f: Fixture) {
  await client.query('DELETE FROM "HouseholdInvitation" WHERE "householdId"=$1', [f.householdId]);
  await client.query('DELETE FROM "HouseholdMember" WHERE "householdId"=$1', [f.householdId]);
  await client.query('DELETE FROM "Household" WHERE "id"=$1', [f.householdId]);
  await client.query('DELETE FROM "User" WHERE "id"=ANY($1::text[])', [f.ids]);
}
function tokenFrom(url: string) { return new URL(url).searchParams.get('token')!; }
async function issue(f: Fixture, email = `${f.inviteeId}@example.test`) {
  const result = await households.createInvitation(f.householdId, { email }, f.ownerId);
  return { ...result, token: tokenFrom(result.inviteUrl) };
}

describe('household invitations on isolated PostgreSQL', () => {
  beforeAll(async () => { process.env.FRONTEND_ORIGIN = 'http://localhost:5173'; await client.connect(); });
  afterAll(async () => {
    if (originalFrontendOrigin === undefined) delete process.env.FRONTEND_ORIGIN; else process.env.FRONTEND_ORIGIN = originalFrontendOrigin;
    if (originalBootstrapEmails === undefined) delete process.env.CLERK_BOOTSTRAP_EMAILS; else process.env.CLERK_BOOTSTRAP_EMAILS = originalBootstrapEmails;
    await client.end(); await prisma.db.close();
  });

  it('requires active membership or the explicit bootstrap allowlist to create a household', async () => {
    const f = await fixture();
    const previous = process.env.CLERK_BOOTSTRAP_EMAILS;
    try {
      await expect(households.create({ name: 'Blocked household' }, f.outsiderId)).rejects.toBeInstanceOf(ForbiddenException);
      const ownerHousehold = await households.create({ name: 'Owner household' }, f.ownerId);
      expect(ownerHousehold.role).toBe('OWNER');

      const outsiderEmail = `${f.outsiderId}@example.test`;
      process.env.CLERK_BOOTSTRAP_EMAILS = outsiderEmail;
      const bootstrapHousehold = await households.create({ name: 'Bootstrap household' }, f.outsiderId);
      expect(bootstrapHousehold.role).toBe('OWNER');
      await client.query('DELETE FROM "HouseholdMember" WHERE "householdId"=$1', [ownerHousehold.id]);
      await client.query('DELETE FROM "Household" WHERE "id"=$1', [ownerHousehold.id]);
      await client.query('DELETE FROM "HouseholdMember" WHERE "householdId"=$1', [bootstrapHousehold.id]);
      await client.query('DELETE FROM "Household" WHERE "id"=$1', [bootstrapHousehold.id]);
    } finally {
      if (previous === undefined) delete process.env.CLERK_BOOTSTRAP_EMAILS; else process.env.CLERK_BOOTSTRAP_EMAILS = previous;
      await cleanup(f);
    }
  });

  it('accepts a matching email once and makes the invitee an active household member', async () => {
    const f = await fixture(); const clerkId = `clerk_${f.inviteeId}`; profileEmail.set(clerkId, `${f.inviteeId}@example.test`);
    try { const invite = await issue(f); await households.acceptInvitation({ token: invite.token }, f.inviteeId, clerkId); await expect(households.acceptInvitation({ token: invite.token }, f.inviteeId, clerkId)).rejects.toBeInstanceOf(ConflictException); const row = await client.query('SELECT "role","status" FROM "HouseholdMember" WHERE "householdId"=$1 AND "userId"=$2', [f.householdId, f.inviteeId]); expect(row.rows).toEqual([{ role: 'MEMBER', status: 'ACTIVE' }]); }
    finally { profileEmail.delete(clerkId); await cleanup(f); }
  });

  it('prevents a non-owner from creating invitations and refuses another email identity', async () => {
    const f = await fixture(); const clerkId = `clerk_${f.inviteeId}`; profileEmail.set(clerkId, `${f.outsiderId}@example.test`);
    try { await client.query('INSERT INTO "HouseholdMember" ("id","householdId","userId","role","status") VALUES ($1,$2,$3,\'MEMBER\',\'ACTIVE\')', [randomUUID(), f.householdId, f.inviteeId]); await expect(issue(f, `${f.outsiderId}@example.test`).then(() => households.createInvitation(f.householdId, { email: 'another@example.test' }, f.inviteeId))).rejects.toBeInstanceOf(ForbiddenException); const invite = await issue(f); await expect(households.acceptInvitation({ token: invite.token }, f.inviteeId, clerkId)).rejects.toBeInstanceOf(ForbiddenException); }
    finally { profileEmail.delete(clerkId); await cleanup(f); }
  });

  it('expires invitations and permits only one concurrent acceptance', async () => {
    const f = await fixture(); const clerkId = `clerk_${f.inviteeId}`; profileEmail.set(clerkId, `${f.inviteeId}@example.test`);
    try { const expired = await issue(f); await client.query('UPDATE "HouseholdInvitation" SET "createdAt"=now()-interval \'8 days\', "expiresAt"=now()-interval \'1 minute\' WHERE "id"=$1', [expired.id]); await expect(households.acceptInvitation({ token: expired.token }, f.inviteeId, clerkId)).rejects.toBeInstanceOf(ConflictException); const state = await client.query('SELECT "status" FROM "HouseholdInvitation" WHERE "id"=$1', [expired.id]); expect(state.rows[0].status).toBe('EXPIRED'); const valid = await issue(f); const outcomes = await Promise.allSettled([households.acceptInvitation({ token: valid.token }, f.inviteeId, clerkId), households.acceptInvitation({ token: valid.token }, f.inviteeId, clerkId)]); expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1); expect(outcomes.filter((result) => result.status === 'rejected')).toHaveLength(1); const count = await client.query('SELECT count(*)::int AS count FROM "HouseholdMember" WHERE "householdId"=$1 AND "userId"=$2 AND "status"=\'ACTIVE\'', [f.householdId, f.inviteeId]); expect(count.rows[0].count).toBe(1); }
    finally { profileEmail.delete(clerkId); await cleanup(f); }
  });
});
