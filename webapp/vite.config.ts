import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

import pkg from './package.json' with { type: 'json' }

// A new id for every build. The app compares it with /version.json (never cached) and
// reloads itself when a newer build is on the server.
const BUILD_ID = new Date().toISOString().replace(/\D/g, '').slice(0, 14)

function versionFile(): Plugin {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ build: BUILD_ID }),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(BUILD_ID) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Lets you open the dev server through an HTTPS tunnel (ngrok, cloudflared) for Telegram.
    allowedHosts: true,
    proxy: { '/api': { target: 'http://localhost:8000', ws: true } },
  },
})
