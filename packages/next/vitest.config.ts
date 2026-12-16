import { defineConfig, mergeConfig } from 'vitest/config';
import { vitestThreadsPreset } from '../../vitest.preset.mts';

export default mergeConfig(
  vitestThreadsPreset,
  defineConfig({
    resolve: { dedupe: ['react', 'react-dom'] },
    test: {
      globals: true,
      environment: 'node',
    },
  })
);
