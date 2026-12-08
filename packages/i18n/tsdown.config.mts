import { defineConfig } from 'tsdown';
import { createTsdownConfig, withPackageChecks } from '../../tsdown.preset.mts';

export default defineConfig(
  withPackageChecks(
    createTsdownConfig([
      'src/index.ts',
      'src/internal-compat.ts',
      'src/internal-cookies.ts',
      'src/internal-credentials.ts',
      'src/internal-string.ts',
      'src/internal-vite.ts',
      'src/internal.ts',
    ]).map((config) => ({
      ...config,
      // Keep decodeOptions out of the shared runtime chunk so importing it from gt-i18n/internal/string stays small (gt-vue).
      outputOptions: {
        // A CommonJS import() loads the ESM copy of a dependency; require() stays in the copy the rest of the file uses.
        dynamicImportInCjs: false,
        codeSplitting: {
          groups: [
            { name: 'decodeOptions', test: /string[\\/]decodeOptions\.ts$/ },
          ],
        },
      },
    }))
  )
);
