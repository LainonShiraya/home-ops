# HomeOps performance and hosting cost review

**Date:** 2026-12-30
**Branch:** `feature/production-readiness`
**Environment:** local production builds and Docker; database measurements use only `homeops_phase1b1_test` on `127.0.0.1:51482`. No Railway deployment or `homeops_dev` access was performed.

## Changes in Stage 7C

- Split `DashboardPage`, `CalendarPage`, `ExpensesPage`, `HouseholdPage`, and `SettingsPage` into route-loaded chunks. The app layout, Clerk, and providers remain shared; a page loader keeps navigation usable while a route chunk loads.
- Coalesced overlapping in-app notification refresh triggers. If another refresh signal arrives during a request, one follow-up refresh runs after the active request instead of issuing concurrent duplicate pairs.
- Replaced the push worker's fixed 5-second full-status scans with bounded due-row scans. Each pending and expired-processing scan selects at most 20 due outbox rows. Idle polling backs off from 5 seconds to a 60-second fallback; successful queue activity returns it to 5 seconds. An enqueue schedules a 25 ms same-process wake as an optimization. A periodic database fallback still recovers pending events and expired processing leases after restart.
- Kept transactional outbox creation, idempotency keys, lease recovery, retry/backoff, per-device delivery, endpoint revalidation, and push preferences unchanged. No new service, dependency, or migration was added.
- Replaced row-by-row retention cleanup with server-side filtered deletes: push outbox cleanup remains every 12 hours with 30-day retention; in-app notification cleanup remains daily with 90-day retention.
- Limited recurring-series background scans to active `FIXED_SCHEDULE` series. `AFTER_COMPLETION` series are created by task operations and do not need the periodic scan.
- Enabled Nest shutdown hooks and closed the single shared Prisma 8 database client on module destruction. A production backend process on loopback shut down after `SIGTERM` in the local check.

## Measurements

### Frontend production build

The before build was the Stage 7B production-style build with the same API/key environment shape. The after build uses `VITE_API_URL=/api` and a synthetic publishable-key placeholder.

| Metric | Before route splitting | After route splitting | Change |
| --- | ---: | ---: | ---: |
| Main JS entry | 574.19 kB raw / 165.73 kB gzip | 468.65 kB raw / 137.44 kB gzip | -105.54 kB raw (-18.4%) / -28.29 kB gzip (-17.1%) |
| PWA precache | 627.47 KiB | 629.95 KiB | +2.48 KiB (+0.4%) |
| Vite 500 kB chunk warning | Present | Absent | Main entry is now below the existing warning threshold |

The smaller entry reduces initial JavaScript parse/execute work. The PWA still precaches every route chunk so installed/offline navigation works, so the total precached bytes did not decrease. Current route chunks are separate; an ordinary non-PWA navigation fetches the chunks for the routes a user visits.

### Local runtime and PostgreSQL

The backend measurement used the compiled production NestJS process, loopback-only port `3117`, the isolated test database, an ephemeral VAPID pair, no active push subscriptions, and no pending outbox rows. Twenty-five `/health` calls warmed the process; no authenticated business traffic was generated.

- Backend working set after warm-up: 125 MiB; later idle samples varied up to 187 MiB. Private bytes stayed around 127–129 MiB. This is a short Windows/Docker sample, not a Railway measurement and not a before/after comparison.
- Backend CPU increased by about 0.10 CPU seconds across roughly one minute after warm-up (about 0.17% of one core during that idle sample). This excludes typical authenticated business operations.
- PostgreSQL test container: 51.45 MiB before the backend run, 59.19 MiB after warm-up; the sampled CPU display was 0.00%. Container memory includes PostgreSQL and operating-system/cache effects, so the delta is not attributable to the worker alone.
- Isolated database size: 12,295,191 bytes (about 11.7 MiB). This is the test database, not an estimate of future user data or a Railway volume backup size.
- `pg_stat_activity` showed 5 client sessions at one sample while the backend and the measurement client were connected. This is a snapshot, not the configured pool maximum. The repository has one imported Prisma 8 database client shared by the singleton `PrismaService`; no pool setting was changed because there is no production concurrency evidence yet.
- A typical authenticated browser session was not available for a production-like request capture. The notification provider makes two reads on initial refresh and two reads per 30 seconds while the app is visible (about four notification reads/minute per active browser), plus refreshes caused by focus, opening the panel, or service-worker messages. Overlapping refresh triggers are coalesced.

### Worker polling and cleanup

The pre-change worker polled every five seconds, made two status queries per tick, loaded all pending and processing rows, then filtered due rows in Node. When idle that was 24 status SELECTs/minute, plus the 12-hour cleanup query and per-row deletes when old data existed.

The new idle schedule is 5, 10, 20, 40, then at most 60 seconds between scans. It makes two bounded due-row SELECTs per scan, which settles at 2 SELECTs/minute during a long idle period (about 91.7% fewer status SELECTs than the old 24/minute). Due work keeps the interval at five seconds; an enqueue schedules a short local wake. Restart recovery still checks expired leases and pending rows within the fallback interval. The 12-hour and daily cleanup frequencies did not change; both now delete on the server without first materializing every expired row.

These are code-derived query counts and timing, not a Railway trace. Existing indexes cover `(status, availableAt)` for the pending outbox scan and `(createdAt)` for in-app retention. The expired-processing scan filters `leaseUntil` without a dedicated composite index; at the intended 2–10 user scale no index migration is justified by current evidence. Revisit with `EXPLAIN (ANALYZE, BUFFERS)` on representative production-sized data if the processing queue grows.

## Other cost and query observations

- No connection-pool value was guessed or changed. The single Prisma client is shared across Nest providers and now closes on graceful shutdown.
- Task and notification list providers use bounded pagination/selected relations. No broad query or index rewrite was justified for the expected household size.
- Fixed recurring series are still checked once per minute for cross-restart reliability, but after-completion series no longer enter that background scan. Task list access can also synchronize its household's fixed series so a user returning to the app sees current occurrences.
- No typical-operation CPU profile or authenticated HTTP request count was available without a production-like Clerk session. Do not treat the health-check sample as a business-workload estimate.

## Recommended Railway shape

1. **One application service:** a multi-stage build produces the Vite `dist` and Nest `dist`; one Nest process serves the static frontend/PWA at `/`, API requests under `/api`, and the existing in-process outbox/recurrence timers. It listens on Railway's dynamic `PORT`.
2. **One PostgreSQL service:** set `DATABASE_URL` to Railway's private service URL so application-to-database traffic stays on private networking. Keep PostgreSQL data on the attached persistent volume and configure a tested backup/export routine separately.
3. Keep Clerk keys, VAPID private key, issuer, authorized parties, and production bootstrap setting as service variables/secrets. The public domain must be HTTPS and added exactly to Clerk/CORS allowlists; preserve service-worker root scope and serve manifest, icons, and `sw.js` from the application origin.
4. Stage 7D will need to add the production static/SPА serving and API-prefix routing configuration. It should retain the existing API authentication, CORS, body-size limit, CSP/HSTS deployment responsibilities, and Nest health check.

Railway's current Free plan includes $5/month of usage credit, allows up to 1 vCPU and 0.5 GB RAM per service, and supports a 0.5 GB volume. It sleeps after 5–10 minutes without outbound traffic; Railway explicitly says a worker polling a queue keeps itself awake. The current reliable outbox fallback polls PostgreSQL at least once per minute while idle, so the app should be assumed to remain awake unless a Railway test proves otherwise. This is why a Free plan cannot be promised from the local data.

Railway currently lists RAM at $10/GB-month, CPU at $20/vCPU-month, egress at $0.05/GB, and volume storage at $0.15/GB-month. At the observed local resident-memory scale, a deliberately rough always-on RAM illustration is about $1.25/month for a 0.125 GB backend plus about $0.58/month for a 0.059 GB PostgreSQL container. The idle CPU sample was about $0.03/month at the published rate if it held steady. These are arithmetic illustrations, not a Railway estimate: cloud baseline overhead, real requests, backups, logs, egress, storage growth, billing units, and live worker behavior are unmeasured. The Free $5 credit may cover a small deployment, but the queue worker can keep the service awake and the credit is a limit, not a production availability promise.

For always-on delivery and predictable operation, **Hobby at $5/month is the conservative starting point**; the subscription includes $5 of usage and overage is billed if actual usage exceeds it. A Free-plan trial is reasonable only with explicit monitoring and a test of service sleep, wake-up, worker recovery, and outbox delivery. Railway's public plans and prices can change.

Sources checked 2026-12-30: [Railway pricing](https://docs.railway.com/pricing), [Free plan limits and sleep behavior](https://railway.com/pricing), [billing and private-network egress guidance](https://docs.railway.com/pricing/understanding-your-bill), and [monorepo deployment](https://docs.railway.com/deployments/monorepo).

## Verification

- Targeted worker, retention, recurrence, and PWA regression tests passed.
- Backend unit tests: 50/50; e2e: 3/3; isolated PostgreSQL: 60/60; isolated Prisma migration workflow: 10/10.
- Frontend script tests: LAN 6/6, UUID 3/3, deadlines 6/6, recurrence 3/3, PWA 11/11. Frontend and backend lint and build/typecheck passed.
- `migration:check` passed against the isolated test database.
- Production dependency audits report 0 vulnerabilities in both frontend and backend; `git diff --check` passed.
- The optimized queries and shutdown changes do not alter Clerk auth, household authorization, rate limits, CORS, VAPID validation, endpoint SSRF checks, notification idempotency, or PWA caching rules.
- No schema change or local user database operation was made.
