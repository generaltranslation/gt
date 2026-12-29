import { defineConfig } from 'tsdown';
import {
  createLibraryConfig,
  withPackageChecks,
} from '../../../tsdown.preset.mts';

export default defineConfig(
  withPackageChecks([
    ...createLibraryConfig([
      'src/index.ts',
      'src/parser.ts',
      'src/convert.ts',
      'src/internal.ts',
    ]),
  ])
);
