import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(new URL('../dist/manifest.webmanifest', import.meta.url), 'utf8'));
const serviceWorker = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8');
const viteConfig = await readFile(new URL('../vite.config.ts', import.meta.url), 'utf8');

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

test('HTML declares Apple touch icon and viewport safe-area support', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /viewport-fit=cover/);
});
