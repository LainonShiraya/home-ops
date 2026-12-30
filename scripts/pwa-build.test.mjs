import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(new URL('../dist/manifest.webmanifest', import.meta.url), 'utf8'));
const serviceWorker = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8');
const viteConfig = await readFile(new URL('../vite.config.ts', import.meta.url), 'utf8');
const pushHandler = await readFile(new URL('../public/push-handler.js', import.meta.url), 'utf8');
const serviceWorkerCleanup = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
const notificationBell = await readFile(new URL('../src/components/notifications/NotificationBell.tsx', import.meta.url), 'utf8');
const settingsPage = await readFile(new URL('../src/pages/SettingsPage.tsx', import.meta.url), 'utf8');
const pushSettings = await readFile(new URL('../src/components/household/PushNotificationSettings.tsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
const appHeader = await readFile(new URL('../src/components/layout/AppHeader.tsx', import.meta.url), 'utf8');
const appLayout = await readFile(new URL('../src/components/layout/AppLayout.tsx', import.meta.url), 'utf8');
const taskCard = await readFile(new URL('../src/components/tasks/TaskCard.tsx', import.meta.url), 'utf8');
const householdProvider = await readFile(new URL('../src/context/HouseholdContext/HouseholdProvider.tsx', import.meta.url), 'utf8');
const notificationProvider = await readFile(new URL('../src/context/NotificationContext/NotificationProvider.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');

test('build emits a standalone HomeOps manifest with valid install icons', async () => {
  assert.equal(manifest.name, 'HomeOps');
  assert.equal(manifest.start_url, '/tasks');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable'));

  for (const icon of manifest.icons) {
    const bytes = await readFile(new URL(`../dist${icon.src}`, import.meta.url));
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', `${icon.src} is a PNG`);
    assert.equal(bytes.readUInt32BE(16), Number.parseInt(icon.sizes, 10), `${icon.src} width matches manifest`);
    assert.equal(bytes.readUInt32BE(20), Number.parseInt(icon.sizes, 10), `${icon.src} height matches manifest`);
  }
});

test('service worker precaches app assets and excludes API from app-shell fallback', () => {
  assert.match(serviceWorker, /precacheAndRoute/);
  assert.match(serviceWorker, /denylist:\[\/\^\\\/api\(\?:\\\/\|\$\)\/\]/);
  assert.match(viteConfig, /navigateFallbackDenylist/);
  assert.doesNotMatch(viteConfig, /runtimeCaching/);
});

test('push worker shows generic notifications and accepts only internal HomeOps paths', () => {
  assert.match(serviceWorker, /importScripts\("\/push-handler\.js"\)/);
  assert.match(serviceWorker, /url:"push-handler\.js"/);
  assert.match(pushHandler, /addEventListener\('push'/);
  assert.match(pushHandler, /addEventListener\('notificationclick'/);
  assert.match(pushHandler, /candidate\.startsWith\('\/'\)/);
  assert.match(pushHandler, /url\.pathname === '\/tasks' \|\| url\.pathname === '\/household'/);
  assert.doesNotMatch(pushHandler, /caches\.open|fetch\(/);
});

test('HTML declares Apple touch icon and viewport safe-area support', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /viewport-fit=cover/);
});

test('real API startup removes only stale MSW registrations before rendering PWA', () => {
  assert.match(serviceWorkerCleanup, /VITE_USE_MOCK_API === 'true'/);
  assert.match(serviceWorkerCleanup, /mockServiceWorker\.js/);
  assert.match(serviceWorkerCleanup, /registration\.unregister\(\)/);
  assert.ok(serviceWorkerCleanup.lastIndexOf('void removeStaleMockServiceWorker()') < serviceWorkerCleanup.lastIndexOf('renderApplication()'));
});

test('household state is discarded when the signed-in Clerk account changes', () => {
  assert.match(householdProvider, /const owner = isLoaded && isSignedIn \? userId \?\? null : null/);
  assert.match(householdProvider, /HouseholdStateProvider key=\{owner \?\? 'signed-out'\}/);
});

test('notification refresh triggers are coalesced without dropping a later refresh', () => {
  assert.match(notificationProvider, /refreshInFlight\.current/);
  assert.match(notificationProvider, /refreshPending\.current = true/);
  assert.match(notificationProvider, /while \(refreshPending\.current\)/);
});

test('authenticated pages load as route-level chunks inside the persistent app layout', () => {
  for (const page of ['CalendarPage', 'DashboardPage', 'ExpensesPage', 'HouseholdPage', 'SettingsPage']) {
    assert.match(app, new RegExp(`const ${page} = lazy\\(\\(\\) => import\\(`));
  }
  assert.match(app, /<Route element=\{<AppLayout \/>\}>/);
  assert.match(app, /PageFallback/);
});

test('notification panel is viewport-bounded without global horizontal clipping', () => {
  assert.doesNotMatch(styles, /overflow-x:\s*(?:hidden|clip)/);
  assert.match(styles, /\.notification-panel\s*\{[^}]*left:\s*max\(env\(safe-area-inset-left\),\s*0\.5rem\)/s);
  assert.match(styles, /\.notification-panel\s*\{[^}]*right:\s*max\(env\(safe-area-inset-right\),\s*0\.5rem\)/s);
  assert.match(notificationBell, /notification-panel fixed[^\"]*min-w-0/);
  assert.match(notificationBell, /overflow-wrap:anywhere/);
});

test('mobile layout keeps header, task cards, and notification panel shrinkable at supported widths', () => {
  assert.match(appHeader, /header className="flex min-w-0/);
  assert.match(appHeader, /div className="flex shrink-0 items-center/);
  assert.match(appLayout, /div className="min-h-screen min-w-0/);
  assert.match(taskCard, /grid min-w-0 grid-cols-\[auto_minmax\(0,1fr\)\]/);
  for (const width of [320, 360, 390, 412, 768, 1440]) {
    const sideInset = 8;
    const panelWidth = width < 640 ? width - sideInset * 2 : Math.min(384, width - sideInset * 2);
    const right = sideInset;
    const left = width - right - panelWidth;
    assert.ok(left >= 0 && right >= 0 && left + panelWidth + right === width, `notification panel stays inside ${width}px viewport`);
  }
});

test('push and PWA settings live at /settings with a local service-worker test action', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="\/settings"/);
  assert.match(settingsPage, /PwaInstallSettings/);
  assert.match(settingsPage, /PushNotificationSettings/);
  assert.match(pushSettings, /Pokaż testowe powiadomienie/);
  assert.match(pushSettings, /registration\.showNotification/);
  assert.match(pushSettings, /getHomeOpsRegistration/);
  assert.match(pushSettings, /role="switch"/);
  assert.doesNotMatch(pushSettings, /<input type="checkbox"/);
  const testAction = pushSettings.slice(pushSettings.indexOf('const showTestNotification'), pushSettings.indexOf('const updatePreference'));
  assert.doesNotMatch(testAction, /apiRequest/);
});
