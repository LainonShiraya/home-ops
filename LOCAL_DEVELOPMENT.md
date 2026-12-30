# HomeOps: local development

## 1. Prepare local environment files

Use Node.js 24.11+ (or 22.18+), npm, and Docker Desktop. From the repository root, copy each example only when its local file does not already exist. These commands do not overwrite existing settings:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

Fill the values in those files without committing either `.env` file. The root file is for Vite; the backend file is for NestJS and Prisma. This guide and the `dev:stack` script do not read or print their contents.

Install the locked dependencies:

```powershell
npm ci
npm --prefix backend ci
```

## 2. Configure Clerk development

1. In the [Clerk Dashboard](https://dashboard.clerk.com/), create a Clerk application and use its **Development** instance.
2. Under **SSO connections**, add **Google** and enable it for users. Clerk supplies shared OAuth credentials for development; you do not need to create a Google Cloud OAuth client for this local instance.
3. Under **Access mode**, choose **Invite-only** and save. This prevents arbitrary new Clerk accounts from signing up.
4. Open **Invitations** in the Clerk Dashboard and invite the Google email addresses for both test accounts. Each person must accept using that exact Google account. This is separate from HomeOps household invitations.
5. In **API keys**, copy the development publishable key into both `VITE_CLERK_PUBLISHABLE_KEY` in root `.env` and `CLERK_PUBLISHABLE_KEY` in `backend/.env`. Put the secret key only in `backend/.env` as `CLERK_SECRET_KEY`.
6. Set `CLERK_ISSUER` to the exact issuer/Frontend API URL for that development instance shown by Clerk. The backend compares this value to the verified token issuer.
7. Set all local origins exactly as shown below (no trailing slash):

```dotenv
# root .env
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...   # paste your development publishable key
VITE_API_URL=http://localhost:3000

# backend/.env
CLERK_PUBLISHABLE_KEY=pk_test_...        # same development publishable key
CLERK_SECRET_KEY=sk_test_...             # keep private; backend only
CLERK_ISSUER=https://your-instance.clerk.accounts.dev
CLERK_AUTHORIZED_PARTIES=http://localhost:5173
CLERK_BOOTSTRAP_EMAILS=owner@example.com
FRONTEND_ORIGIN=http://localhost:5173
FRONTEND_ORIGINS=http://localhost:5173
PORT=3000
```

`FRONTEND_ORIGINS` controls Nest CORS, while `CLERK_AUTHORIZED_PARTIES` is passed to Clerk's backend token verification. The React app mounts Clerk sign-in at `/sign-in` and sign-up at `/sign-up`; redirects return to the requested same-origin app path. The provider explicitly allows `http://localhost:5173`. If you use Clerk Account Portal invitation links, set its sign-in and sign-up fallback redirect URLs to `http://localhost:5173/tasks` in **Account Portal → Redirects**.

**Important distinction:** Invite-only controls accounts allowed into the Clerk application. HomeOps household invitations are separate, hashed, one-time tokens. A new local HomeOps identity must either match an unexpired HomeOps household invitation or an explicit `CLERK_BOOTSTRAP_EMAILS` entry. The bootstrap list is for initial setup only: put the verified email of the first owner there, let that account sign in and create a household, then remove the email from `backend/.env`. The owner can then send account two a HomeOps invitation from **Household**. Keep Clerk's Invite-only mode enabled as a separate access control. HomeOps does not create Clerk invitations or send household invitation email. Existing legacy HomeOps users can link their verified matching Clerk email.

## 3. Start local PostgreSQL and apply migrations

Start the repository's PostgreSQL 16 Compose service. It binds to loopback only at port `15432` and uses a persistent volume:

```powershell
docker compose -f backend/compose.yaml up -d postgres
```

Before applying migrations, verify that this exact URL names the local Compose database and that this is the intended target. The command below uses the repository's local development credentials; it does not read `backend/.env` for its database target:

```powershell
$env:DATABASE_URL = 'postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev'
npm --prefix backend run db:migrate -- --db $env:DATABASE_URL
```

This applies the committed Prisma ORM 8 migration history to that explicitly selected database. Do not run it with a different or unverified URL. No migrations are run by the development start script. Stop PostgreSQL without deleting its data volume with:

```powershell
docker compose -f backend/compose.yaml stop postgres
```

## 4. Start the API and frontend

After the local database has the migrations applied and both `.env` files are configured, start each process in a separate terminal:

```powershell
# Terminal 1, repository root
$env:DATABASE_URL = 'postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev'
npm --prefix backend run start:dev
```

```powershell
# Terminal 2, repository root
npm run dev
```

Open `http://localhost:5173`. The backend is at `http://localhost:3000`; `GET /health` is public. All other API routes require a verified Clerk session.

For a one-command option, run this from the repository root after the database is migrated:

```powershell
npm run dev:stack
```

It checks only that root `.env` and `backend/.env` exist, starts and waits for the Compose PostgreSQL service, then checks the Prisma migration status against the known local Compose URL before launching NestJS plus Vite. If migrations are pending or the contract signature does not match, it stops and prints the exact local `db:migrate` command. It does **not** apply migrations and does not print environment-file contents. Stop the app processes with Ctrl+C; stop PostgreSQL separately with the command above.

## 5. Two-account manual test

1. Accept the Clerk invitation for Google account A and sign in at `http://localhost:5173`.
2. Create a household. Add a task assigned to account A and verify its priority determines the points shown after completion.
3. Complete the task, reload the page, reopen it, then complete it again. Confirm the balance follows the backend and does not double-award on a retry.
4. Create a reward and redeem it. Verify the balance debit and pending redemption; approve it as an owner/admin, or reject it and confirm the refund.
5. In Household, invite account B's exact verified Google email and copy the one-time link. Sign out; sign in as account B; open the link and accept it.
6. Confirm both accounts see the same household, account B has member permissions, and a user without membership cannot access that household's tasks, points, or rewards.
7. Sign in as B and attempt an owner-only member/invitation action; it should be rejected. As A, remove B and confirm B loses access.

If the frontend publishable key is missing, it displays a setup error. If backend Clerk settings are missing, protected API calls fail closed with a readable API configuration error; there is no anonymous fallback.

## 6. LAN development on Windows

Start the existing local stack on the computer connected to the same Wi-Fi or private Ethernet network:

```powershell
npm run dev:stack:lan
```

The script selects a private IPv4 address from a non-virtual adapter, skips loopback, Docker, WSL, Hyper-V, VPN, and common virtual adapter names, waits for the local PostgreSQL container, and checks migration status before starting the API and Vite. It does not apply migrations, read or print `.env` contents, or change the PostgreSQL port binding. Vite listens on `0.0.0.0:5173` for LAN access and HMR. NestJS listens only on the selected LAN IPv4 at port `3000`. PostgreSQL remains bound to `127.0.0.1:15432`.

If automatic selection picks the wrong physical adapter, pass the correct IPv4 address assigned to that adapter:

```powershell
npm run dev:stack:lan -- --ip 192.168.1.42
```

The script prints the selected mobile frontend and API addresses. Open the **Mobile frontend** URL on the phone; do not use `localhost` there. API calls use the same selected LAN address. The origin allowlists are set for exactly `http://localhost:5173` and the selected `http://<LAN-IP>:5173`; Clerk redirect origins and authorized parties use that same explicit pair. The existing Clerk issuer and keys are preserved from the local environment.

### Android and iOS

1. Connect the phone and development computer to the same non-guest Wi-Fi network. Temporarily disconnect a VPN if it blocks local-network traffic.
2. Start the stack and open the printed mobile frontend address in Chrome on Android or Safari on iOS.
3. Sign in with the configured Clerk Development instance, then check household, task, points, and reward flows. Use the same LAN URL when returning from Google sign-in.
4. If the browser cannot connect, check that the computer's network profile is **Private**, that client/AP isolation is disabled on the Wi-Fi, and that Windows Firewall permits inbound TCP ports `5173` and `3000` on **Private** networks only. If Windows prompts for Node.js access, allow it for Private networks and leave Public networks unchecked. Do not disable Firewall or configure router port forwarding. PostgreSQL port `15432` must not be opened.

### Clerk and HTTP limitations

Use the existing Clerk **Development** keys and issuer. Clerk documents Development instances as supporting HTTP and shared social OAuth credentials. The app supplies the LAN origin to Clerk's exact redirect-origin and backend authorized-party lists; Google continues to redirect through Clerk's configured Development OAuth connection. Clerk documents `localhost` as the standard Development host, but does not explicitly guarantee private-IP LAN origins. Therefore, Google/Clerk sign-in on an actual phone still needs a manual check. Keep token, issuer, and origin validation enabled; do not add wildcards.

HTTP on a private IPv4 address is not a secure context for browser platform features. This LAN mode does not provide Service Workers, installable PWA behavior, Web Push, or other APIs that require HTTPS. Use a properly trusted HTTPS development setup or a real HTTPS deployment for PWA testing. See [PWA_TESTING.md](PWA_TESTING.md).

## 7. Optional HTTPS LAN development helper

The repository retains `npm run dev:stack:lan:https` as an optional internal developer tool. It serves Vite over HTTPS on the selected LAN IPv4, proxies `/api/*` to NestJS on `127.0.0.1:3000`, and leaves PostgreSQL on `127.0.0.1:15432`. It checks the existing local database migration status but does not apply migrations. The helper requires a locally trusted certificate tool and stores its generated leaf certificate under the ignored `.certs/` directory.

This helper is not part of Stage 6A mobile acceptance. Android and iOS acceptance tests are deferred until the HomeOps test environment is available over public HTTPS. The project will not install mkcert or local certificates on phones for that pass. See [PWA_TESTING.md](PWA_TESTING.md).

To use the optional helper in an existing developer certificate setup, run it from the repository root:

```powershell
npm run dev:stack:lan:https
```

To select an IP assigned to a physical Wi-Fi or Ethernet adapter:

```powershell
npm run dev:stack:lan:https -- --ip 192.168.1.42
```

The script prints the selected LAN URL. If the IP changes, run the script again and use its new URL. Vite listens on `0.0.0.0:5173`; NestJS remains bound to `127.0.0.1:3000`; PostgreSQL remains bound to `127.0.0.1:15432`. Permit inbound TCP `5173` on the Windows **Private** network only if prompted. Do not open ports `3000` or `15432` on the firewall.

The script sets the frontend's Clerk redirect-origin allowlist and backend `CLERK_AUTHORIZED_PARTIES` to the local and selected LAN origins. Clerk's existing Development issuer and strict token verification remain in use. The HTTPS mode proxies API traffic same-origin through Vite. Verify Clerk sign-in manually for each developer environment; do not disable verification or widen allowed origins. Web Push and installable PWA features require HTTPS; use the production localhost preview for local service-worker checks, or a public HTTPS test deployment for phone acceptance.
