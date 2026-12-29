import { defineConfig } from 'tsdown';
import {
  createTsdownUnbundleConfig,
  withPackageChecks,
} from '../../../tsdown.preset.mts';

export default defineConfig(
  withPackageChecks(
    [
      createTsdownUnbundleConfig({
        format: 'cjs',
        outDir: 'dist/commonjs',
        dts: false,
        outputOptions: {
          exports: 'named',
        },
      }),
      createTsdownUnbundleConfig({
        format: 'esm',
        outDir: 'dist/module',
        clean: false,
        dts: true,
      }),
    ],
    {
      // dist/module holds ESM syntax in .js files without "type": "module".
      // Metro and other bundlers read it as ESM; Node does not load it.
      ignoreRules: ['unexpected-module-syntax'],
    }
  )
);
