import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { NextConfig } from 'next';
// oxlint-disable-next-line no-restricted-imports -- only loaded from next.config
import * as v from 'valibot';
import { distDir } from '../plugin/nodeCompat';
import { inspectSource } from '../plugin/evidence/inspect';
import {
  checkCoverage,
  readSource,
  digest,
  fail,
  readManifest,
  projectPath,
  readText,
} from '../plugin/evidence/manifest';
import { collectReport } from '../plugin/evidence/report';

export type TranslationEvidenceReport = ReturnType<typeof collectReport>;

const path = v.pipe(v.string(), v.nonEmpty());
const optionsSchema = v.object({
  root: v.optional(path),
  manifestPath: path,
  sourceDirs: v.pipe(v.array(path), v.nonEmpty()),
  onReport: v.custom<
    (
      report: TranslationEvidenceReport,
      meta: { projectDir: string; distDir: string; sourceFiles: string[] }
    ) => void | Promise<void>
  >((value) => typeof value === 'function'),
});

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
  const { sourceDirs, onReport } = result.output;
  const root = realpathSync(result.output.root ?? process.cwd());
  const manifestPath = resolve(root, result.output.manifestPath);
  const { files, markers, fingerprint } = readManifest(root, manifestPath);
  checkCoverage(root, sourceDirs, files);
  const serverOnly = new Set<string>();
  const statements: string[] = [];
  for (const file of files.values()) {
    const source = readSource(root, file);
    inspectSource(source, file, serverOnly, statements);
  }
  const rules = config.turbopack?.rules ?? {};
  let pattern = '*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}';
  // Repeating an alternative keeps the same match without moving an existing rule ahead of its peers.
  while (Object.hasOwn(rules, pattern))
    pattern = pattern.replace('*.{', '*.{js,');
  const loader = {
    loader: join(distDir, 'plugin/evidence/loader.js'),
    options: { root, manifestPath, fingerprint, sourceDirs, statements },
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
        await config.compiler?.runAfterProductionCompile?.(meta);
        if (digest(readText(manifestPath)) !== fingerprint)
          fail('Extraction manifest changed during compilation', manifestPath);
        checkCoverage(root, sourceDirs, files);
        for (const file of files.values()) readSource(root, file);
        await onReport(collectReport(meta.distDir, markers, serverOnly), {
          ...meta,
          sourceFiles: Array.from(files.keys(), (file) =>
            projectPath(meta.projectDir, join(root, file))
          ),
        });
      },
    },
  };
}
