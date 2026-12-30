import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { VitePWA } from 'vite-plugin-pwa'
// https://vite.dev/config/
export default defineConfig({
    server: {
    host: process.env.HOMEOPS_HTTPS_CERT ? "0.0.0.0" : "127.0.0.1",
    port: 5173,
    strictPort: true,
    ...(process.env.HOMEOPS_HTTPS_CERT && process.env.HOMEOPS_HTTPS_KEY ? {
      https: {
        cert: readFileSync(process.env.HOMEOPS_HTTPS_CERT),
        key: readFileSync(process.env.HOMEOPS_HTTPS_KEY),
      },
      proxy: {
        '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/api/, '') },
      },
    } : {}),
  },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png', 'push-handler.js'],
      manifest: {
        name: 'HomeOps',
        short_name: 'HomeOps',
        description: 'Domowe zadania i wspólne cele',
        lang: 'pl',
        start_url: '/tasks',
        scope: '/',
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#4f46e5',
        icons: [
          { src: '/icons/homeops-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/homeops-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/homeops-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['/push-handler.js'],
        globPatterns: ['**/*.{html,js,css,svg,png,woff2}'],
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        enabled: Boolean(process.env.HOMEOPS_HTTPS_CERT && process.env.HOMEOPS_HTTPS_KEY),
        type: 'module',
      },
    }),
  ],
})
