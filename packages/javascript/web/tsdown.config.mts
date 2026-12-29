import { defineConfig } from 'tsdown';
import {
  createLibraryConfig,
  withPackageChecks,
} from '../../../tsdown.preset.mts';

export default defineConfig(
  withPackageChecks(
    createLibraryConfig([
      'src/index.ts',
      'src/client.ts',
      'src/cookies.ts',
      'src/server.ts',
      'src/vite.ts',
    ])
  )
);
