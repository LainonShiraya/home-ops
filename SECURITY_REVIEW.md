# HomeOps production security review

**Date:** 2026-12-30
**Branch:** `feature/production-readiness`
**Scope:** application code, API authorization, Clerk authentication, input validation, Web Push, PWA/service worker behavior, release artifacts, and production dependency advisories. This review does not certify a deployed environment.

## Findings and remediation

| Finding | Severity | Result |
| --- | --- | --- |
| Any valid Clerk identity could be provisioned locally, and a user without membership could create a household and become its owner. Clerk Invite-only mode alone was not a server-side HomeOps authorization check. | High | Fixed. New local identities require a matching unexpired household invitation or an explicit verified-email bootstrap entry. Household creation requires active membership or bootstrap authorization. Added isolated PostgreSQL coverage. |
| Request bodies and several unbounded text, integer, and assignment-list inputs could consume excess resources or exceed database field limits. | Medium | Fixed. JSON bodies are limited to 32 KB; task, reward, invitation, points, and assignee inputs have explicit bounds and validation tests. |
| Authenticated API callers had no per-actor request ceiling. | Medium | Fixed for a single process. Added 300 reads/minute and 60 writes/minute per authenticated actor with `Retry-After`. The production Railway path also limits API traffic to 600 requests/minute per `X-Real-IP` in this single process. Multi-replica coordination and a separate WAF remain outside this single-service design. |
| Household context could retain data when the signed-in Clerk account changed without a full reload. | Medium | Fixed by keying and remounting the provider per authenticated Clerk user; regression coverage added. |
| Security headers were not set by the API. | Low | Fixed. All modes set `nosniff`, frame denial, referrer policy, and disabled camera/microphone/geolocation. Production additionally sets HSTS and a Clerk-aware CSP. |

## Controls reviewed

- Clerk tokens are verified through the Clerk backend SDK; the application checks the configured issuer and authorized parties. An optional exact JWT audience is supported through `CLERK_JWT_AUDIENCE` and should be configured only if the Clerk session token actually carries that audience.
- API routes derive actor identity from verified authentication. Household-scoped reads and writes check active membership; owner-only membership and invitation operations enforce role checks. IDs are not treated as authorization.
- DTO validation is global with `whitelist` and `forbidNonWhitelisted`. The reviewed SQL access uses Prisma ORM builders or parameterized tagged SQL.
- CORS uses explicit configured origins. API authentication uses bearer tokens rather than ambient cookies, so the current API flow does not rely on cookie authorization.
- Web Push subscription registration validates HTTPS endpoints against provider host allowlists and rejects non-public DNS addresses; delivery rechecks endpoints. Payloads are generic, recipients are scoped to active household membership and preferences, and retries are per device.
- In-app notifications are recipient-scoped, bounded in pagination, and filtered by active membership. Web Push preferences do not disable in-app notifications.
- PWA precache contains public app-shell assets only. API and authentication responses are not runtime-cached, `/api` is excluded from app-shell fallback, and no offline mutation queue is present. React renders user strings as text; no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function` use was found in the reviewed frontend source.
- The production frontend build has source maps disabled/absent and does not include the MSW worker. Local stale MSW registration cleanup runs before the app uses the real API.
- The production Nest process serves the built frontend from the same origin. Only hashed public assets receive immutable caching; the HTML, manifest, and service worker use `no-cache`. `/api` bypasses SPA fallback and missing asset paths remain 404s.
- Production startup requires Clerk secret/public keys, issuer, and authorized parties. The CSP uses the configured HTTPS Clerk issuer origin plus the documented Clerk challenge/protection and Google OAuth origins. Production health responses remain small and contain no readiness details.
- On the Railway public ingress, the app uses Railway's documented `X-Real-IP` header for a bounded, single-process 600 requests/minute API ceiling; authenticated actor limits remain in place. This is not a distributed limiter and does not replace a WAF for hostile public traffic.
- The release-style frontend build was run with `VITE_API_URL=/api` and a synthetic publishable-key placeholder. The bundle contains the same-origin API prefix, no `http://localhost:3000`, no source maps, and no MSW worker asset. It does contain the expected MSW cleanup code and generic `localhost` URL handling from bundled libraries; those strings are not API endpoints or mock assets. Production builds must receive the real production Clerk publishable key and the intended API origin through build environment variables.

## Repository and history scan

- No ignored file remains tracked (`git ls-files -ci --exclude-standard` returned no paths). Local `.env` files and generated build directories remain ignored and are not part of the diff.
- The ignored local `backend/.env` contains configured Clerk and VAPID credentials and the ignored `backend/.env.test` contains a test database URL. These remain local, were not printed or added to Git, and are not present in the release-style frontend build. The Clerk publishable key is public configuration, not a private secret.
- The two historical versions of `backend/.env.test` were scanned without printing contents. No Clerk/VAPID private-key format, credential-bearing database URL, or non-fixture email pattern was found.
- Stage 7A's full history review found one likely personal first name in a deleted seed, alongside synthetic fixture data; it found no credential or additional real identifying data. The history was left intact as instructed. No actual credential value is included in this report.

## Bootstrap and account provisioning

`CLERK_BOOTSTRAP_EMAILS` is a comma-separated allowlist of exact verified email addresses for initial HomeOps setup. Use it only to provision the first owner, have that owner create a household, then remove the address from the local or deployed environment. Subsequent new users must match an unexpired HomeOps household invitation. Existing legacy users can link only through a matching verified Clerk email. Keep Clerk's own Invite-only setting enabled as an independent control. Do not leave a bootstrap entry configured indefinitely: an allowlisted account can create a household while the entry remains active.

## Deployment requirements and acceptance still open

The repository now provides a single-service Docker image and Railway instructions in `DEPLOYMENT.md`. Before public production traffic:

1. Deploy only behind Railway's HTTPS ingress, set the exact production Clerk issuer and allowed origin, and verify CSP/HSTS and sign-in in a real browser. The current localhost-only checks cannot validate a real Clerk production instance or Google OAuth consent configuration.
2. Keep a single replica unless rate limiting is moved to a shared edge/service. The 600 requests/minute IP ceiling and actor limiter are process-local.
3. Configure and exercise database backup/restore and Railway's usage hard limit before storing production data.
4. Remove `CLERK_BOOTSTRAP_EMAILS` once the first production household owner is provisioned.
5. Exercise real backend-to-device Web Push and closed-app delivery with consenting test accounts; the current local test button only asks the local service worker to display a notification.
6. Deploy only a production bundle built with the production Clerk publishable key and `/api`; the Docker build explicitly checks that mock mode is disabled. Local ignored `.env` files are excluded from the build context.

The deployment artifacts and code controls are prepared, but no public deployment, production Clerk setup, real-device test, Railway backup restore, or spend measurement has been completed. Do not treat this review as production acceptance.

## Verification

The recorded local checks for this review are:

- Frontend lint and production build/typecheck: passed.
- Backend lint and production build: passed.
- Frontend scripts: LAN configuration 6/6, secure UUID 3/3, deadlines 6/6, recurrence 3/3, PWA 9/9 passed.
- Backend unit tests: 45/45 passed; e2e: 3/3 passed.
- PostgreSQL integration tests: 60/60 passed against the dedicated loopback test database `homeops_phase1b1_test` on port `51482` only.
- Prisma `migration:check`: passed against that isolated test database.
- `npm audit --omit=dev`: frontend and backend each report 0 vulnerabilities.
- Prisma migration workflow tests: 10/10 passed using test-owned ephemeral databases and a test-owned Docker container.
- `git diff --check`: passed.

No test in this review is authorized to connect to or modify `homeops_dev`.
