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

## Run the API

```powershell
npm run start:dev
```

The API listens on port 3000 by default.
