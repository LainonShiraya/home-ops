# HomeOps backend

NestJS API for HomeOps. The backend uses Prisma ORM 8.0.1 with the PostgreSQL contract-based client. The PostgreSQL library and its Prisma platform packages are pinned together in `package.json` and `package-lock.json`.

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

The optional Compose service uses PostgreSQL 16, binds only to localhost port 55432, and persists data in the `homeops-postgres-data` volume.

```powershell
docker compose up -d postgres
```

For this local service, use:

```text
postgresql://homeops:homeops_dev_only@127.0.0.1:55432/homeops_dev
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
$env:DATABASE_URL = "postgresql://homeops:homeops_dev_only@127.0.0.1:55432/homeops_dev"
npm run db:migrate -- --db $env:DATABASE_URL
```

For a different environment, pass its connection explicitly with `--db`; never rely on an unknown `.env` value for migration commands. Production deployments should apply committed migrations to a named production ref from CI after backup and review. Do not use `db init`, `db update`, or `db sign` as a substitute for reviewing a migration.

To inspect a database’s migration state, provide its connection explicitly:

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

## Household membership integrity

The membership row is retained when a person leaves or is removed. `status` records the current lifecycle state; rejoining reactivates the existing `(householdId, userId)` row. `joinedAt` is nullable so migration does not invent a historical join time for rows created before this field existed. New membership flows must set it.

The database's partial unique index prevents more than one `OWNER` with `ACTIVE` status per household, and a check prevents an owner row from being changed to another status. These constraints do not ensure that a household has at least one active owner. The application must create a household and its owner membership together and transfer ownership in a serialized transaction. Household services and authentication are not implemented yet, so the exact-one-owner invariant is not currently guaranteed by an application write path.

Composite foreign keys require task creators, task assignees, task point recipients, reward creators, reward redemption requesters/processors, and point-account users to have a membership row in the same household. They do not prove that the membership is currently `ACTIVE` and do not provide authorization. Services verify active membership and role for every operation. Household owner transfers still need to be serialized by the future membership service.

The Phase 1B.1 migration only adds lifecycle columns, indexes, checks, and foreign keys. It does not repair or delete records. PostgreSQL rejects the migration if existing rows violate the owner uniqueness or household membership constraints; inspect and resolve such rows explicitly before retrying. Do not apply it to a database whose contents have not been verified.

The PostgreSQL integration tests require an explicitly set `PHASE1B1_TEST_DATABASE_URL`. This name is retained for compatibility with the Phase 1B.1 suite; it must point only to a disposable, loopback database whose name begins with `homeops_phase1b1_`. Run the Phase 1A, 1B.1, 1B.2, and 1B.3 migrations on that database before `test:db`. The config assigns this validated URL to the Prisma runtime directly, so tests do not fall back to the application database URL.

```powershell
$env:PHASE1B1_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:<port>/homeops_phase1b1_integrity"
npm run test:db
```

Migration workflow tests start a uniquely named local PostgreSQL 16 container, create uniquely named `homeops_phase1b1_migration_` databases, and remove both databases and the container after the suite. They use a temporary copy of the committed migration history and an isolated Prisma config, so they do not read `.env` or use the application database URL. Docker Desktop or a Docker-compatible daemon must be available:

```powershell
npm run test:migrations
```

## Task completion and points

The task and points API is household scoped. Task creation uses the authenticated actor as `createdBy`; clients cannot submit a creator identity. Configure an award with the optional `pointsAwarded` field (zero by default). Unless `pointsAwardedTo` is set, the assigned member receives the points. Every task request requires a trusted actor attached as `request.user.id` by an authentication guard or middleware. Authentication is not implemented yet, so the task and points routes return `401` until a real authentication integration supplies that context. They never accept an actor ID from a body, query, or header.

Available routes:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/tasks?householdId=<id>` | List household tasks for an active member |
| `POST` | `/tasks` | Create a task; `householdId`, task fields, `assigneeId`, optional `pointsAwarded` and optional `pointsAwardedTo` |
| `PATCH` | `/tasks/:id` | Edit a non-completed task as its creator or a household admin |
| `DELETE` | `/tasks/:id` | Delete a non-completed task as its creator or a household admin |
| `POST` | `/tasks/:id/complete` | Complete an assigned task and award points |
| `POST` | `/tasks/:id/reopen` | Reopen a tracked completion and reverse its award |
| `GET` | `/households/:householdId/points/me` | Read the trusted actor's current balance |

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

The household points and rewards workflow tests require the same isolated disposable PostgreSQL setup as `test:db`; the migration workflow suite also verifies a fresh Phase 1A → 1B.1 → 1B.2 → 1B.3 initialization and preservation of existing task-ledger rows.
