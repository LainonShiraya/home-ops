# HomeOps PWA verification

## Desktop verification

The production build and PWA artifact checks run locally on `localhost`, which browsers treat as a secure context. From the repository root:

```powershell
npm run build
npm run test:pwa
npm run preview -- --host 127.0.0.1
```

Open the printed localhost address in Chrome or Edge. In DevTools **Application**, confirm the HomeOps manifest uses `standalone` and lists 192 px, 512 px, and maskable icons. Confirm the service worker is active and Cache Storage contains only the Workbox app-shell precache: HTML, built JS/CSS, manifest, and public icons. API responses, Clerk responses, user records, tokens, and authorization headers must not appear in cache storage.

Use the browser install prompt or menu, relaunch the app, and verify it opens without browser chrome. Check offline messaging, safe-area spacing, bottom navigation, and the update notice. Updates must wait for the user to choose **Odśwież**; they must not reload an unsaved form.

The service worker precaches public static assets only, has no runtime API cache or background sync, and excludes `/api` navigations from its app-shell fallback. Offline mutations are not supported.

## Physical-device acceptance — pending public HTTPS test environment

Android and iOS acceptance tests are deferred until HomeOps has a test deployment served over public HTTPS. This project will not install mkcert or local certificates on phones for this acceptance pass.

When the public HTTPS test environment is available:

1. Open the public HTTPS URL in Android Chrome and install HomeOps from the browser prompt/menu.
2. Open the same URL in iOS Safari and use **Share → Add to Home Screen**.
3. Launch both installed apps and confirm standalone presentation, notch/status-bar safe areas, bottom navigation, and small-screen scrolling.
4. Verify Clerk sign-in and household scoping, offline messaging without offline data mutations, account switching without stale private data, and the update prompt while a form has unsaved edits.
5. Inspect Cache Storage on both platforms and confirm that only public static assets are cached, with no API or Clerk responses.

## Optional developer LAN HTTPS mode

The existing `npm run dev:stack:lan:https` helper remains available for developers who already use a locally trusted certificate setup. It is optional and is not required for Stage 6A acceptance. The ordinary `npm run dev:stack:lan` HTTP mode does not enable service workers. See [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) for the helper's network and port behavior.
