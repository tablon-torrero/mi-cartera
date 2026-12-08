import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      // el manual es una página aparte: que no la sustituya la app
      workbox: { navigateFallbackDenylist: [/manual\.html/] },
      manifest: {
        name: 'Mi Cartera',
        short_name: 'Cartera',
        description: 'Seguimiento personal de inversiones y dividendos',
        lang: 'es',
        theme_color: '#0F5C55',
        background_color: '#EEF1EC',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
} as any);
