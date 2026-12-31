import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

export function createV12EsbuildCompilerPlugin(sideRoot) {
  const req = createRequire(path.join(sideRoot, 'package.json'));
  const compiler = req('@generaltranslation/compiler');
  return compiler.esbuild();
}

// Stable's compiler matches compiled jsx(T, ...) calls rather than raw TSX, so run
// esbuild's JSX transform first to match a Vite production pipeline.
export function createStablePostJsxEsbuildPlugin(sideRoot, fileFilter) {
  const req = createRequire(path.join(sideRoot, 'package.json'));
  const esbuild = req('esbuild');
  const raw = req('@generaltranslation/compiler').default.raw(
    {},
    { framework: 'esbuild' }
  );
  return {
    name: 'gt-stable-compiler-post-jsx',
    setup(build) {
      build.onLoad({ filter: fileFilter }, async (args) => {
        const src = await fs.readFile(args.path, 'utf8');
        const { code } = await esbuild.transform(src, {
          loader: 'tsx',
          jsx: 'automatic',
          format: 'esm',
        });
        const out = raw.transform.call(
          {},
          code,
          args.path.replace(/\.tsx$/, '.js')
        );
        return {
          contents: out ? out.code : code,
          loader: 'js',
          resolveDir: path.dirname(args.path),
        };
      });
    },
  };
}
