import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { NextConfig } from 'next';
// oxlint-disable-next-line no-restricted-imports -- only loaded from next.config
import * as v from 'valibot';
import { distDir } from '../plugin/nodeCompat';
import { inspectSource } from '../plugin/evidence/inspect';
import {
  readSource,
  digest,
  readManifest,
  readText,
} from '../plugin/evidence/manifest';
import { fail, projectPath } from '../plugin/evidence/scope';
import { collectReport } from '../plugin/evidence/report';

export type TranslationEvidenceReport = ReturnType<typeof collectReport>;

const path = v.pipe(v.string(), v.nonEmpty());
const optionsSchema = v.object({
  manifestPath: path,
  onReport: v.custom<
    (
      report: TranslationEvidenceReport,
      meta: { projectDir: string; distDir: string; sourceFiles: string[] }
    ) => void | Promise<void>
  >((value) => typeof value === 'function'),
});

// An absolute path lets next build <app-dir> load the config from a parent directory.
function appDirectory(manifestPath: string) {
  const cwd = realpathSync(process.cwd());
  if (!isAbsolute(manifestPath)) return cwd;
  const markers = [
    'package.json',
    'next.config.js',
    'next.config.mjs',
    'next.config.ts',
    'next.config.mts',
  ];
  for (
    let dir = dirname(manifestPath);
    dirname(dir) !== dir;
    dir = dirname(dir)
  ) {
    if (dir === cwd || markers.some((name) => existsSync(join(dir, name))))
      return realpathSync(dir);
  }
  fail(
    'Could not locate the Next.js application for the manifest',
    manifestPath
  );
}

/** Installs production Turbopack instrumentation and reports the current build after existing compiler hooks. */
export function withTranslationEvidence(
  config: NextConfig,
  options: v.InferInput<typeof optionsSchema>
): NextConfig {
  const result = v.safeParse(optionsSchema, options);
  if (!result.success)
    fail(
      'Invalid withTranslationEvidence option',
      v.getDotPath(result.issues[0]) ?? 'options'
    );
  const { onReport } = result.output;
  const app = appDirectory(result.output.manifestPath);
  const manifestPath = resolve(app, result.output.manifestPath);
  const { scope, files, markers, fingerprint } = readManifest(
    app,
    manifestPath
  );
  scope.checkCoverage(files);
  const serverOnly = new Set<string>();
  const statements: string[] = [];
  for (const file of files.values()) {
    const source = readSource(scope.root, file);
    inspectSource(source, file, serverOnly, statements);
  }
  const rules = config.turbopack?.rules ?? {};
  let pattern = '*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}';
  // Repeating an alternative keeps the same match without moving an existing rule ahead of its peers.
  while (Object.hasOwn(rules, pattern))
    pattern = pattern.replace('*.{', '*.{js,');
  const loader = {
    loader: join(distDir, 'plugin/evidence/loader.js'),
    options: { app, manifestPath, fingerprint, statements },
  };
  return {
    ...config,
    turbopack: {
      ...config.turbopack,
      rules: {
        [pattern]: [
          {
            condition: { all: ['production', { not: 'foreign' }] },
            loaders: [loader],
          },
        ],
        ...rules,
      },
    },
    compiler: {
      ...config.compiler,
      async runAfterProductionCompile(meta) {
        if (meta.projectDir && realpathSync(meta.projectDir) !== app)
          fail(
            'Extraction project does not match the Next.js application',
            manifestPath
          );
        await config.compiler?.runAfterProductionCompile?.(meta);
        if (digest(readText(manifestPath)) !== fingerprint)
          fail('Extraction manifest changed during compilation', manifestPath);
        scope.checkCoverage(files);
        for (const file of files.values()) readSource(scope.root, file);
        await onReport(collectReport(meta.distDir, markers, serverOnly), {
          ...meta,
          sourceFiles: Array.from(files.keys(), (file) =>
            projectPath(meta.projectDir, join(scope.root, file))
          ),
        });
      },
    },
  };
}
