import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { NextConfig } from 'next';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import { distDir } from '../nodeCompat';
import { inspectSources } from './inspect';
import { readSource, digest, readManifest, readText } from './manifest';
import { fail, projectPath } from './scope';
import { collectReport } from './report';

export type ReportHandler = (
  report: ReturnType<typeof collectReport>,
  meta: { projectDir: string; distDir: string; sourceFiles: string[] }
) => void | Promise<void>;

export function invalidOption(
  wrapper: 'withTranslationChunks' | 'withTranslationEvidence',
  path: string | null
): never {
  const key = path ?? 'options';
  const expected =
    key === 'manifestPath'
      ? 'a non-empty string'
      : key === 'autoInject'
        ? 'a boolean (true or false)'
        : key === 'onReport'
          ? 'a function'
          : 'an object';
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened: 'Invalid ' + wrapper + ' option',
      details: key,
      fix: 'Set ' + key + ' to ' + expected + ' in next.config',
    })
  );
}

export function installEvidence(
  config: NextConfig,
  {
    app,
    manifestPath: input,
    onReport,
  }: {
    app: string;
    manifestPath: string;
    onReport: ReportHandler;
  }
): NextConfig {
  const manifestPath = resolve(app, input);
  const { scope, files, markers, fingerprint } = readManifest(
    app,
    manifestPath
  );
  scope.checkCoverage(files);
  const { serverOnly, statements } = inspectSources(scope.root, files);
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
