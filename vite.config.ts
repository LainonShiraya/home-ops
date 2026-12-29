import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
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
  ],
})
