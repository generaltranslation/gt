import react from '@vitejs/plugin-react';
import { vite as gtCompiler } from '@generaltranslation/compiler';
import { gtReact } from 'gt-react/vite';
import { defineConfig } from 'vite';

const isSplice = process.env.GT_DELIVERY === 'splice';
const spliceEmit =
  process.env.GT_SPLICE_EMIT === 'static' ? 'static' : 'runtime';
const hashStrategy =
  process.env.GT_SPLICE_HASH_STRATEGY === 'locale' ? 'locale' : 'chunk';
const liveSwitch =
  process.env.GT_SPLICE_LIVE_SWITCH === 'false' ? false : undefined;

export default defineConfig({
  plugins: [
    gtCompiler(
      isSplice
        ? {
            delivery: {
              mode: 'splice',
              emit: spliceEmit,
              hashStrategy,
              ...(liveSwitch !== undefined ? { liveSwitch } : {}),
            },
          }
        : undefined
    ),
    // Passes GT_PROJECT_ID to initializeGTSPA; a spliced build must still load no catalog with it
    ...(isSplice ? [gtReact()] : []),
    react(),
  ],
  // pnpm installs gt-react's React peer into the workspace package, so its
  // imports can resolve a separate copy; bundle only the app's copy, as the
  // other bundler test apps do.
  resolve: { dedupe: ['react', 'react-dom'] },
  ...(process.env.GT_OUT_DIR
    ? { build: { outDir: process.env.GT_OUT_DIR } }
    : {}),
});
