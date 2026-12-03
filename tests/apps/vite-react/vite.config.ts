import react from '@vitejs/plugin-react';
import { vite as gtCompiler } from '@generaltranslation/compiler';
import { gtReact } from 'gt-react/vite';
import { defineConfig } from 'vite';

const isSplice = process.env.GT_DELIVERY === 'splice';

export default defineConfig({
  plugins: [
    gtCompiler(isSplice ? { delivery: 'splice' } : undefined),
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
