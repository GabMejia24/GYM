import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { normalizeBase } from './src/lib/basePath.ts';
import { checkBuildEnv } from './src/lib/buildEnv.ts';
import { APP_NAME, SHORT_NAME } from './src/lib/edition.ts';

// "/" in development and tests; "/repository-name/" on GitHub Pages.
const base = normalizeBase(process.env.BASE_PATH);

export default defineConfig({
  base,
  plugins: [
    react(),
    {
      name: 'public-values-only',
      // Production builds only: development and tests may use a local server and fake keys.
      apply: 'build',
      configResolved: (config) => checkBuildEnv(config.env),
    },
    {
      name: 'app-name',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME),
    },
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: APP_NAME,
        short_name: SHORT_NAME,
        lang: 'es',
        display: 'standalone',
        id: base,
        start_url: base,
        scope: base,
        theme_color: '#0D0D0F',
        background_color: '#0D0D0F',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Sites on one origin share the caches.
        cacheId: 'entreno',
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/test/setup.ts'],
          // Whole-screen tests take a couple of seconds, and several times that on a busy machine.
          testTimeout: 20_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          environment: 'node',
          include: ['supabase/tests/**/*.test.ts'],
        },
      },
    ],
  },
});
