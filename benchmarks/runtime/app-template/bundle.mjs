import { build } from 'esbuild';
import { esbuild as gtCompiler } from '@generaltranslation/compiler';

const [entry, outfile] = process.argv.slice(2);

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  jsx: 'automatic',
  logLevel: 'warning',
  plugins: [gtCompiler()],
});
