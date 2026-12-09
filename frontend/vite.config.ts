import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { PWA_CACHE_ID } from './src/pwa/cache.ts'

const brandCatalog = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('./src/locales/ru/common.json', import.meta.url)),
    'utf8',
  ),
) as { brand: { name: string } }

const brandName = brandCatalog.brand.name
const apiProxy = { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } }

export default defineConfig({
  build: {
    rolldownOptions: {
      input: {
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        offline: fileURLToPath(new URL('./offline.html', import.meta.url)),
      },
    },
  },
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      workbox: {
        cacheId: PWA_CACHE_ID,
        clientsClaim: true,
        navigateFallback: null,
        globPatterns: ['offline.html', 'assets/*.{js,css,woff2,svg,png}'],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, request, url }) =>
            sameOrigin && request.mode === 'navigate' &&
            !/^\/(?:api|assets|brand|avatars)(?:\/|$)/i.test(url.pathname),
          handler: 'NetworkOnly',
          options: { precacheFallback: { fallbackURL: '/offline.html' } },
        }],
      },
      manifest: {
        name: brandName,
        short_name: brandName,
        description: 'Персональный ИИ-наставник по обучению',
        start_url: '/',
        display: 'standalone',
        background_color: '#F8F2EA',
        theme_color: '#F8F2EA',
        icons: [
          {
            src: '/brand/logo-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/brand/pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/brand/pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/brand/pwa-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
})
