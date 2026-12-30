# HomeOps backend

NestJS API for HomeOps. The backend uses Prisma ORM 8.0.1 with the PostgreSQL contract-based client. The PostgreSQL library and its Prisma platform packages are pinned together in `package.json` and `package-lock.json`.

For complete first-run Clerk, PostgreSQL, and frontend instructions, see [../LOCAL_DEVELOPMENT.md](../LOCAL_DEVELOPMENT.md).

## Requirements

- Node.js 24.11 or newer on the 24.x line (22.18+ on 22.x is also supported by Prisma ORM 8).
- npm 10 or newer.
- PostgreSQL 15 or newer.

## Install

From `backend/`:

```powershell
npm ci
```

## Start a fresh local PostgreSQL database

The optional Compose service uses PostgreSQL 16, binds only to localhost port 15432, and persists data in the `homeops-postgres-data` volume.

```powershell
docker compose up -d postgres
```

For this local service, use:

```text
postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev
```

Copy `.env.example` to `.env` and set `DATABASE_URL` to that local URL before starting the API. Do not use the development credentials in a shared or production environment. Stop the container with `docker compose stop`; do not use `down -v` unless you intend to delete the local database volume.

## Prisma contract and migrations

`src/prisma/contract.prisma` is the schema source. `contract.json` and `contract.d.ts` are generated artifacts and should be committed with it. Contract emission is offline and does not connect to PostgreSQL:

```powershell
npm run contract:emit
```

The active Prisma ORM 8 migration history is configured at `migrations-v8/`. The pre-GA `migrations/` metadata is retained unchanged while this baseline is established; do not point Prisma commands at a database whose state has not been verified.

For a fresh schema baseline, emit the contract, plan from the empty state, and inspect the generated migration files before applying them:

```powershell
npm run contract:emit
npm run migration:plan -- --name initial-baseline --from @empty
npm run migration:check
```

The plan is an offline file operation. Review `migration.ts`, `ops.json`, and `migration.json` under `migrations-v8/app/`. A planned migration is applied only to an explicitly chosen database. For the local Compose database:

```powershell
$env:DATABASE_URL = "postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev"
npm run db:migrate -- --db $env:DATABASE_URL
```

For a different environment, pass its connection explicitly with `--db`; never rely on an unknown `.env` value for migration commands. Production deployments should apply committed migrations to a named production ref from CI after backup and review. Do not use `db init`, `db update`, or `db sign` as a substitute for reviewing a migration.

To inspect a database migration state, provide its connection explicitly:

```powershell
npm run migration:status -- --db $env:DATABASE_URL
```

For subsequent schema changes, name the starting contract explicitly (for this repository, the production ref):

```powershell
npm run migration:plan -- --from production --name describe-the-change
npm run migration:check
```

## Run the API

```powershell
npm run start:dev
```

The API listens on port 3000 by default.

## Authentication and local setup

Copy the root `.env.example` to `.env` for Vite and `backend/.env.example` to `backend/.env` for the API. Use your own Clerk development instance values. The backend requires `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, the exact `CLERK_ISSUER` shown for that instance, and a comma-separated `CLERK_AUTHORIZED_PARTIES` list containing the frontend origins. `FRONTEND_ORIGIN` is the single origin used to construct invitation links; `FRONTEND_ORIGINS` is the CORS allowlist. Do not commit populated env files or share secret keys.

In Clerk, enable email sign-in and Google as a social connection. Configure Google OAuth credentials in the Clerk Dashboard for the development instance; use a separate live Clerk instance and production Google OAuth credentials for production. The SPA uses Clerk's hosted React sign-in/sign-up components and obtains session tokens for API requests. The Nest global guard verifies tokens with Clerk and only `/health` is public. Production must set all backend and frontend environment variables to matching HTTPS origins.

To start a new local database, start the documented Compose PostgreSQL service, copy `backend/.env.example`, and use the exact local Compose URL in `DATABASE_URL`. Apply committed migrations with `npm run db:migrate -- --db $env:DATABASE_URL` from `backend/`. This command is intended for that explicitly selected local database. Never point it at an unknown database. Start the frontend from the repository root with `npm run dev`; set `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_API_URL` in the root environment.

The authenticated routes added in this phase are:

| Method | Route | Access |
| --- | --- | --- |
| `GET` | `/auth/me` | Any signed-in user; synchronizes the verified Clerk profile |
| `PATCH` | `/auth/settings` | Own notification mute setting |
| `GET` | `/notifications/push/config` | Public VAPID key and server availability for the signed-in user |
| `GET` / `PATCH` | `/notifications/push/preferences` | Read or update the signed-in user's global and category preferences |
| `POST` / `DELETE` | `/notifications/push/subscriptions` | Register or remove the current browser device for the signed-in user |
| `POST` | `/notifications/push/subscriptions/status` | Check current-device subscription ownership |
| `GET` | `/notifications` | Page through the signed-in user's in-app notifications |
| `GET` | `/notifications/unread-count` | Read the in-app unread count |
| `PATCH` | `/notifications/:id/read` | Mark one owned visible item as read |
| `PATCH` | `/notifications/read-all` | Mark current visible items as read |
| `DELETE` | `/notifications/:id` | Soft-delete one owned item |
| `DELETE` | `/notifications` | Soft-delete all of the signed-in user's items |
| `GET` / `POST` | `/households` | List memberships / create a household and OWNER atomically |
| `GET` | `/households/:householdId` | Active household member |
| `GET` | `/households/:householdId/members` | Active household member |
| `POST` | `/households/:householdId/invitations` | Owner creates one-time invite link |
| `DELETE` | `/households/:householdId/invitations/:invitationId` | Owner revokes a pending invite |
| `PATCH` | `/households/:householdId/members/:userId/role` | Owner promotes/demotes an active member |
| `DELETE` | `/households/:householdId/members/:userId` | Owner removes an active member |
| `POST` | `/invitations/accept` | Signed-in user with matching verified email |

Owners create invitations with `POST /households/:householdId/invitations`; the API returns the link once and stores only a token hash. The owner shares that link out of band. Acceptance requires a verified signed-in Clerk email that matches the invitation. There is no email delivery service in this phase.

Task completion/reopen and reward redemption use the existing server endpoints and `Idempotency-Key` UUIDs. The frontend refreshes balance from `/households/:householdId/points/me`; it does not calculate or persist points locally. Reward redemption can be approved/rejected by an owner/admin, or cancelled by its requester; rejection/cancellation refunds the snapshotted cost atomically.

In-app notification rows are created in the existing task/reward business transaction, using the existing event recipient selection and excluding the actor and inactive members. They are independent of VAPID and Web Push opt-in. The API only exposes items for the authenticated recipient and active household memberships; requests for another user's ID return not found. User deletes are soft deletes, followed by hard deletion after 90 days. The additive Prisma 8 migration was applied to local `homeops_dev` after a separate authorization, verified backup, and before/after data comparison. Other environments still require their own reviewed migration rollout.

`npm run test:db` accepts only `PHASE1B1_TEST_DATABASE_URL` pointed at a disposable loopback PostgreSQL database whose name begins `homeops_phase1b1_`. Run the migration workflow suite separately with `npm run test:migrations`; it creates its own uniquely named Docker container and disposable databases. Neither suite reads `backend/.env`.

Web Push VAPID keys are optional; unset keys do not block normal HomeOps use. Generate and store them only in ignored `backend/.env`. See [../WEB_PUSH.md](../WEB_PUSH.md) for the outbox, security checks, endpoint behavior, and device testing. The push schema migration is additive and opts all existing users out by default.

## Household membership integrity

The membership row is retained when a person leaves or is removed. `status` records the current lifecycle state; rejoining reactivates the existing `(householdId, userId)` row. `joinedAt` is nullable so migration does not invent a historical join time for rows created before this field existed. New membership flows must set it.

The database's partial unique index prevents more than one `OWNER` with `ACTIVE` status per household, and a check prevents an owner row from being changed to another status. Household creation creates its owner membership in the same transaction. Ownership transfer is intentionally not exposed yet.

Composite foreign keys require task creators, task assignees, task point recipients, reward creators, reward redemption requesters/processors, and point-account users to have a membership row in the same household. They do not prove that the membership is currently `ACTIVE` and do not provide authorization. Services verify active membership and role for every operation. Household owner transfers still need to be serialized by the future membership service.

The Phase 1B.1 migration only adds lifecycle columns, indexes, checks, and foreign keys. It does not repair or delete records. PostgreSQL rejects the migration if existing rows violate the owner uniqueness or household membership constraints; inspect and resolve such rows explicitly before retrying. Do not apply it to a database whose contents have not been verified.

The PostgreSQL integration tests require an explicitly set `PHASE1B1_TEST_DATABASE_URL`. This name is retained for compatibility with the Phase 1B.1 suite; it must point only to a disposable, loopback database whose name begins with `homeops_phase1b1_`. Run the Phase 1A, 1B.1, 1B.2, 1B.3, and 1C migrations on that database before `test:db`. The config assigns this validated URL to the Prisma runtime directly, so tests do not fall back to the application database URL.

```powershell
$env:PHASE1B1_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:<port>/homeops_phase1b1_integrity"
npm run test:db
```

Migration workflow tests start a uniquely named local PostgreSQL 16 container, create uniquely named `homeops_phase1b1_migration_` databases, and remove both databases and the container after the suite. They use a temporary copy of the committed migration history and an isolated Prisma config, so they do not read `.env` or use the application database URL. Docker Desktop or a Docker-compatible daemon must be available:

```powershell
npm run test:migrations
```

## Task completion and points

The task and points API is household scoped. Task creation uses the authenticated actor as `createdBy`; clients cannot submit a creator identity. Configure an award with the optional `pointsAwarded` field (zero by default). Unless `pointsAwardedTo` is set, the assigned member receives the points. Every protected request requires a verified Clerk session; the global guard maps its Clerk subject to the internal `User.id` and attaches that trusted ID as `request.user.id`. Actor IDs are never accepted from a body, query, or header.

Available routes:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/tasks?householdId=<id>` | List household tasks for an active member |
| `POST` | `/tasks` | Create a task; `householdId`, task fields, `assigneeId`, optional `pointsAwarded` and optional `pointsAwardedTo` |
| `PATCH` | `/tasks/:id` | Edit a non-completed task as its creator or a household admin |
| `DELETE` | `/tasks/:id` | Delete a non-completed task as its creator or a household admin |
| `POST` | `/tasks/:id/complete` | Complete an assigned task and award points |
| `POST` | `/tasks/:id/reopen` | Reopen a tracked completion and reverse its award |
| `POST` | `/tasks/:id/checklist` | Add a checklist item as the task creator or an owner/admin |
| `PATCH` | `/tasks/:id/checklist/:itemId` | Edit item text as creator/owner/admin, or toggle completion as an active assignee |
| `DELETE` | `/tasks/:id/checklist/:itemId` | Remove an item as the task creator or an owner/admin |
| `GET` | `/households/:householdId/points/me` | Read the trusted actor's current balance |

Checklist requests are scoped through the task's household and require active membership. Only the task creator or an active owner/admin can change checklist contents; only active task assignees can toggle item completion. Checklist content is limited to 50 items per task and 300 characters per item. Checklist changes do not create point transactions or alter balances. Completed and skipped occurrences cannot be edited. For recurring tasks, each generated occurrence gets fresh unchecked items from the series template. Editing “this occurrence” affects only that task; editing “this and future” updates the series snapshot used for later occurrences while retaining the existing state of prior occurrences. The initial template snapshot migration copies only existing task descriptions and checklist rows and does not fabricate checklist entries.

Completion and reopening require an `Idempotency-Key` header containing a UUID. A retry with the same key returns the stored completion. Each new completion after a reopen is a separate historical event. The points ledger and cached balance update in one PostgreSQL transaction; concurrent completion/reopen requests serialize on the task row. A reopen is rejected with `409` if the recipient has spent the awarded points, and the balance cannot become negative. A completed legacy task with no `TaskCompletion` cannot be reopened because the migration intentionally does not invent historical point transactions. New task completion/reversal events are in `PointsTransaction`; existing balances remain unchanged and have no fabricated ledger entries.

The Phase 1B.2 migrations do not rewrite existing data. The migration will stop safely if a legacy `Task.pointsAwardedTo` points outside its household or if an existing `HouseholdPoints.points` value is negative; resolve those records explicitly before retrying.

## Rewards

Rewards are scoped to a household. Only an active `OWNER` or `ADMIN` can create, edit, or archive rewards and approve/reject redemptions. Any active member can request a redemption; members can view their own requests, while owners and admins can view all household requests. The actor always comes from the trusted request context.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/households/:householdId/rewards` | List active rewards |
| `POST` | `/rewards` | Create a reward with `householdId`, `title`, optional `description`, and nonnegative `cost` |
| `PATCH` | `/rewards/:id` | Edit title, description, or current cost |
| `DELETE` | `/rewards/:id` | Archive a reward while retaining its redemption history |
| `GET` | `/households/:householdId/redemptions` | List the actor's requests, or all requests for an owner/admin |
| `POST` | `/rewards/:id/redemptions` | Request redemption; requires an UUID `Idempotency-Key` header |
| `POST` | `/redemptions/:id/approve` | Approve a pending request without refunding its debit |
| `POST` | `/redemptions/:id/reject` | Reject a pending request and refund its snapshotted cost |
| `POST` | `/redemptions/:id/cancel` | Cancel a pending request and refund its snapshotted cost |

The redemption, its negative `REWARD_REDEMPTION` ledger entry, and the balance debit commit atomically. Rejection or cancellation records a positive `REWARD_REFUND` entry referencing the original debit and credits the same shared `HouseholdPoints` balance in that transaction. A row lock and terminal status prevent a redemption from being settled twice. Price edits do not change `costSnapshot`. Rewards are archived instead of physically deleted, preserving existing redemption references. Zero-cost rewards create a redemption without a zero-value ledger entry.

For example, after authentication is connected, a client can complete a task with:

```http
POST /tasks/6d7f0b37-a678-43b4-9cb6-d3ddf31ec7cc/complete
Idempotency-Key: 41bad978-3dc9-4c85-9157-42d1de310c3b
```

The household points, reward, and invitation workflow tests require the same isolated disposable PostgreSQL setup as `test:db`; the migration workflow suite verifies fresh Phase 1A -> 1B.1 -> 1B.2 -> 1B.3 -> 1C initialization and preservation of existing task-ledger rows.
