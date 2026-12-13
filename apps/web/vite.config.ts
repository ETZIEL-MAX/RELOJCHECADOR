import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  resolve: {
    alias: {
      // En desarrollo se usa el código fuente de shared (sin compilar).
      '@relochecador/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'RELOchecador',
        short_name: 'Checador',
        description: 'Reloj checador con ubicación y reconocimiento facial',
        lang: 'es-MX',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        // La API nunca se cachea: una checada siempre debe llegar al servidor.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    proxy: { '/api': process.env.VITE_API_ORIGIN ?? 'http://localhost:3000' },
  },
});
