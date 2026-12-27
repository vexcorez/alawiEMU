import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const ROOT_DIR = import.meta.dirname;

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'assets/aistudio/Gemini_Generated_Image_tgqduztgqduztgqd__1__37be840f.png',
        ],
        manifest: {
          id: '/',
          name: 'alawiEMU Retro Gaming Platform',
          short_name: 'alawiEMU',
          description: 'Your personal retro-gaming ecosystem, browser library, Cloud Save Vault, achievements, and social community.',
          theme_color: '#111214',
          background_color: '#111214',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['games', 'entertainment', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
        '@alawiemux/types': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/types/src/index.ts'),
        '@alawiemux/vfs': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/vfs/src/index.ts'),
        '@alawiemux/renderer': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/renderer/src/index.ts'),
        '@alawiemux/audio': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/audio/src/index.ts'),
        '@alawiemux/mobile-input': path.resolve(
          ROOT_DIR,
          'vendor/alawiemux/packages/mobile-input/src/index.ts'
        ),
        '@alawiemux/runtime': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/runtime/src/index.ts'),
        '@alawiemux/sdk': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/sdk/src/index.ts'),
        '@alawiemux/ui': path.resolve(ROOT_DIR, 'vendor/alawiemux/packages/ui/src/index.ts'),
        '@alawiemux/plugin-memory-xray': path.resolve(
          ROOT_DIR,
          'vendor/alawiemux/packages/plugins/memory-xray/src/index.ts'
        ),
        '@alawiemux/plugin-soullink': path.resolve(
          ROOT_DIR,
          'vendor/alawiemux/packages/plugins/soullink/src/index.ts'
        ),
        '@alawiemux/plugin-netplay-rtc': path.resolve(
          ROOT_DIR,
          'vendor/alawiemux/packages/plugins/netplay-rtc/src/index.ts'
        ),
        '@alawiemux/plugin-cloud-sync-delta': path.resolve(
          ROOT_DIR,
          'vendor/alawiemux/packages/plugins/cloud-sync-delta/src/index.ts'
        ),
      },
    },
    worker: {
      format: 'es' as const,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/@supabase')) return 'supabase';
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) return 'motion';
            if (id.includes('node_modules/gsap')) return 'gsap';
            if (id.includes('node_modules/@hugeicons')) return 'hugeicons';
            if (id.includes('node_modules/nostalgist')) return 'nostalgist';
            if (id.includes('node_modules/lucide-react')) return 'icons';
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
    preview: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
  };
});
