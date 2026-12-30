# HomeOps Web Push

HomeOps uses browser Web Push with VAPID and its existing PWA service worker. It does not use a paid push vendor or a separate queue. Existing users are opted out until they enable push and choose categories.

In-app notifications are a separate channel. They are stored for active household recipients during the same transaction as the business event and do not depend on VAPID, Web Push permission, or a registered device. Turning Web Push off does not turn off the notification bell.

## Configuration

From `backend/`, generate a VAPID pair locally:

```powershell
npx web-push generate-vapid-keys
```

Put the generated values in the ignored `backend/.env` file, never in the repository or frontend environment:

```dotenv
VAPID_PUBLIC_KEY=<generated public key>
VAPID_PRIVATE_KEY=<generated private key>
VAPID_SUBJECT=mailto:your-real-operations-address@example.com
```

`VAPID_SUBJECT` must be a `mailto:` address or an HTTPS URL. The public key is returned by the authenticated API to the signed-in browser; the private key is read only by NestJS. If the three settings are absent or invalid, HomeOps remains available and push delivery stays disabled.

## Architecture and privacy

- `PushSubscription` stores a unique browser endpoint and its encryption keys for one authenticated HomeOps user. A browser endpoint can be transferred only by an authenticated registration from the currently signed-in account. API responses never return endpoints or subscription keys.
- `PushNotificationPreference` has a global switch and one opt-in switch per category. All switches default to `false`.
- Successful task assignment changes, task completion by another user, reward purchase, and reward approval/rejection add a minimal event to `PushNotificationOutbox` in the same PostgreSQL transaction as the business operation. Own actions, reads, idempotent retries, recurrence generation, and checklist item changes do not enqueue messages.
- The same business-event call creates an idempotent `Notification` row in that transaction before checking push configuration or user push preferences. It stores a generic Polish title/message and a constrained internal destination. A push delivery failure therefore cannot roll back or remove the in-app item.
- The bell only returns notifications for the signed-in user and currently active household memberships. Removed or departed households disappear from the list and unread count. Items are soft-deleted on user request and permanently purged after 90 days.
- A NestJS worker leases outbox work, rechecks active household membership and current preferences, and records per-device delivery attempts. Retries are bounded to five attempts with exponential backoff. HTTP 404/410 removes an expired subscription. Old sent and failed outbox rows are removed after 30 days.
- Provider delivery is best-effort. Web Push does not guarantee exactly-once presentation: a crash after a provider accepts a message but before HomeOps records success can cause a retry.
- Notification text is generic and excludes task titles, descriptions, reward names, Clerk tokens, and household data. Clicks open only `/tasks` or `/household` in the app.
- Registration accepts HTTPS endpoints only for the exact FCM, Mozilla, and Apple browser push hosts. DNS results must be public IP addresses. The `web-push` client sends directly to the endpoint and does not follow redirects.
- The service worker displays and opens notifications but adds no API, Clerk, account, or notification data to Workbox runtime caches. Push payloads are not stored for offline replay.

## API

All routes require a verified Clerk session. The actor is always derived from that session; request bodies contain no user or household recipient ID.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/notifications/push/config` | Return VAPID configured state and public key only |
| `GET` | `/notifications/push/preferences` | Read the signed-in user's own preferences |
| `PATCH` | `/notifications/push/preferences` | Update the signed-in user's own global/category preferences |
| `POST` | `/notifications/push/subscriptions` | Register/transfer the current browser subscription to the signed-in user |
| `POST` | `/notifications/push/subscriptions/status` | Check whether the posted endpoint belongs to the signed-in user |
| `DELETE` | `/notifications/push/subscriptions` | Remove the signed-in user's matching endpoint |

The authenticated in-app routes are separate from the push routes:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/notifications?limit=20&cursor=...` | Read the signed-in user's newest items (limit 1–50, cursor pagination) |
| `GET` | `/notifications/unread-count` | Read the current unread count |
| `PATCH` | `/notifications/:id/read` | Mark one owned, visible item as read |
| `PATCH` | `/notifications/read-all` | Mark visible unread items as read |
| `DELETE` | `/notifications/:id` | Soft-delete one owned item |
| `DELETE` | `/notifications` | Soft-delete all of the signed-in user's items |

The API derives the recipient from the verified Clerk session. List, count, and read operations hide items from households where membership is no longer active; another user's notification ID does not grant access. The 6C migration only adds the `Notification` table, its constraints, foreign keys, and indexes. It does not seed users or change Web Push settings.

There is no public send-to-user route or backend test-send endpoint. The **Pokaż testowe powiadomienie** button calls `showNotification` on the active HomeOps PWA registration and displays a local notification on this device; it does not enqueue a push or contact another device. On Clerk sign-out or account switch, the PWA clears the browser's local subscription. On a new account the user must opt in again.

## Testing

Desktop localhost is a secure context. Vite development mode does not serve the production PWA worker unless its optional HTTPS mode is enabled. For real local service-worker testing, use the production build and localhost preview:

```powershell
npm run preview:stack
```

This builds the frontend, then starts the local backend and serves the production build at `http://localhost:5173`. It uses the repository's existing local Compose database and checks migrations without applying them. Stop it with Ctrl+C. Do not run this command if you do not intend to start the local `homeops_dev` stack.

The app removes an old registration whose script is `mockServiceWorker.js` before mounting the real app, except when `VITE_USE_MOCK_API=true`. If DevTools still shows an old MSW controller, close other HomeOps tabs and reload once; the app unregisters that stale worker and then registers `/sw.js` from the production build. Push settings only use an active `/sw.js` registration.

With VAPID configured and the backend pointed at the intended local database:

1. Run `npm run preview:stack`, then open `http://localhost:5173`.
2. Sign in and open **Ustawienia → Powiadomienia push**. Explicitly enable the current device; the permission prompt appears only after this click.
3. Use **Pokaż testowe powiadomienie** to check local notification display without sending a Web Push. To test actual Web Push delivery, create the matching event with another household member and check the browser notification and internal click destination.
4. Disable global push and confirm a queued item is not delivered. Disable one category and confirm other enabled categories remain active.
5. Disable the current device, sign out, then sign in as another account in the same browser. Confirm the old local subscription is removed and the new account receives nothing until it opts in.
6. On Android Chrome, test an installed app over HTTPS. On iOS/iPadOS, first add HomeOps to the Home Screen, launch its standalone app, then enable push. Test on a public HTTPS environment; local certificates on phones are not part of acceptance.

Automated tests use an isolated PostgreSQL database and mock the Web Push provider. The integration suite covers event categories, idempotency, transaction rollback, pagination, read/delete operations, membership loss, and operation without VAPID. The migration workflow verifies the additive table and constraints on disposable databases. Do not apply this migration to `homeops_dev` as part of tests.

## Stage 6 acceptance tests still pending

The following checks require a public HTTPS test deployment and/or physical devices. They have not been treated as verified by localhost or source-level regression tests:

- Install the PWA and verify standalone behavior on physical Android and iOS devices.
- Verify an actual backend Web Push delivery using the deployed VAPID configuration and a consenting test account.
- Verify delivery and click behavior while the app is closed, including browser/OS-specific limits.
- Verify Clerk sign-in and authorized API calls on the public HTTPS origin.
- Switch accounts and sign out on a device with a subscription; confirm the previous account's subscription is removed and no private notification content crosses accounts.
- Create an in-app notification on one device and verify polling/synchronization on another signed-in device.
- Visually inspect notification dropdown and task modal at supported mobile/tablet/desktop widths in a rendered browser.

The **Pokaż testowe powiadomienie** button only asks the active HomeOps service worker to display a local notification on the current browser. It does not call the backend, exercise VAPID, deliver to another device, or create an in-app notification. Use a real business event from another household member to test backend Web Push end to end.

## Migration safety

The Prisma 8 migration is additive and creates subscription, preference, outbox, and per-device delivery tables. It does not backfill users or enable any preference. Review the migration package and run `npm run migration:check` from `backend/`. Apply it only to an explicitly selected, disposable test database first. Applying it to local `homeops_dev` requires a separate confirmation, a verified backup, a verified target, and then:

```powershell
$env:DATABASE_URL = "postgresql://<local-user>:<local-password>@127.0.0.1:<port>/<verified-database>"
npm run db:migrate -- --db $env:DATABASE_URL
```

Never use an implicit `.env` target for this command.
