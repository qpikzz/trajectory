import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const brandCatalog = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('./src/locales/ru/common.json', import.meta.url)),
    'utf8',
  ),
) as { brand: { name: string } }

const brandName = brandCatalog.brand.name

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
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
