import { defineConfig } from 'tsdown';
import {
  createTsdownConfig,
  withPackageChecks,
} from '../../../tsdown.preset.mts';

const deps = {
  neverBundle: [
    /^vue$/,
    /^vue\//,
    /^generaltranslation$/,
    /^generaltranslation\//,
    /^gt-i18n$/,
    /^gt-i18n\//,
    /^vite$/,
  ],
};

const configs = createTsdownConfig(
  ['src/index.ts', 'src/spa.ts', 'src/testing.ts', 'src/vite.ts'],
  deps
).map((config) => ({
  ...config,
  // Keep declared runtime dependencies external in both formats. The shared
  // preset only applies this policy to CJS, while modern consumers load ESM.
  deps: { onlyBundle: false, ...deps },
  outputOptions: {
    // A single-letter alias can collide with the type-only M export in shared declarations.
    minifyInternalExports: false,
    comments: {
      annotation: true,
      jsdoc: false,
      legal: true,
    },
  },
}));

export default defineConfig(withPackageChecks(configs));
