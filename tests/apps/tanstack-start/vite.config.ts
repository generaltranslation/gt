import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { gtEdgeVite } from 'gt-edge/vite';
import { gtTanstackStart } from 'gt-tanstack-start/plugin/vite';
import { defineConfig } from 'vite';

// scripts/check-splice.mjs builds with delivery: 'splice' for gt-edge/tanstack-start
const isSplice = process.env.GT_DELIVERY === 'splice';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
  },
  plugins: [
    // The e2e suite also serves this app as a prerendered SPA shell.
    tanstackStart(process.env.GT_TEST_SPA ? { spa: { enabled: true } } : {}),
    react(),
    gtTanstackStart({
      // The e2e suite reuses this app with locale routing enabled.
      config: process.env.GT_TEST_CONFIG ?? 'gt.config.json',
      // check-splice.mjs checks the splice manifest names this cookie
      ...(isSplice && { enableI18nCookieName: 'app.i18n' }),
      // Opted in so the e2e suite also covers compiled route chunks.
      experimentalCompilerOptions: {
        type: 'babel',
        ...(isSplice && { delivery: { mode: 'splice' } }),
      },
    }),
    // Hosts serve dist/client before the server, so the headers move out of it
    ...(isSplice
      ? [
          gtEdgeVite({
            build: 'verify',
            headersRoot: 'dist/server/_gt-headers',
          }),
        ]
      : []),
  ],
});
