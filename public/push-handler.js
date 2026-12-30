const safeHomeOpsPath = (candidate) => {
  if (typeof candidate !== 'string' || !candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return null;
  try {
    const url = new URL(candidate, self.location.origin);
    if (url.origin !== self.location.origin || url.username || url.password || url.search || url.hash) return null;
    return url.pathname === '/tasks' || url.pathname === '/household' ? url.pathname : null;
  } catch {
    return null;
  }
};

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 180) : 'Masz nowe powiadomienie.';
  const path = safeHomeOpsPath(payload.url) ?? '/tasks';
  event.waitUntil(self.registration.showNotification('HomeOps', {
    body,
    icon: '/icons/homeops-192.png',
    badge: '/icons/homeops-192.png',
    data: { url: path },
  }).then(async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) client.postMessage({ type: 'homeops:notifications-changed' });
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safeHomeOpsPath(event.notification.data?.url) ?? '/tasks';
  const target = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin || typeof client.focus !== 'function') continue;
      const navigated = typeof client.navigate === 'function' ? await client.navigate(target) : client;
      if (navigated) {
        await navigated.focus();
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
