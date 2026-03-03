import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      devOptions: {
        enabled: true,
        type: 'module',
      },
      includeAssets: ['apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Glack',
        short_name: 'Glack',
        description: 'Slack-like team chat',
        theme_color: '#3F0E40',
        background_color: '#1D1C1D',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
  server: {
    https: {
      // Use the project cert so other devices on the network can trust it.
      // In Docker the certs dir is mounted at /certs; locally it's ../certs.
      cert: fs.readFileSync(path.resolve(__dirname, '../certs/cert.pem')),
      key: fs.readFileSync(path.resolve(__dirname, '../certs/key.pem')),
    },
    host: '0.0.0.0', // Listen on all network interfaces
    port: 3100,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8180',
        changeOrigin: true,
        xfwd: true,
      },
      '/uploads': {
        target: 'http://localhost:8180',
        changeOrigin: true,
        xfwd: true,
      },
      '/ws': {
        target: 'ws://localhost:8180',
        ws: true,
        changeOrigin: true,
        xfwd: true,
      },
      '/rtc': {
        target: 'http://localhost:7880',
        ws: true,
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
});
