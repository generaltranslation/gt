import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
// oxlint-disable-next-line no-restricted-imports -- only loaded from next.config
import * as v from 'valibot';
import { readCatalogs } from '../plugin/chunks/catalogs';
import { enrollInjected } from '../plugin/chunks/automatic';
import { discoverSegments } from '../plugin/chunks/segments';
import { distDir } from '../plugin/nodeCompat';
import {
  appDirectory,
  fail,
  nonEmptyPath,
  projectPath,
} from '../plugin/evidence/scope';
import { withTranslationEvidence } from './evidence';
import { associate } from '../plugin/chunks/associate';
import { readOutputs } from '../plugin/chunks/outputs';

const optionsSchema = v.object({
  manifestPath: nonEmptyPath,
  /** Wrap locally defined server pages and nested layouts during production builds. */
  autoInject: v.optional(v.boolean(), false),
});

function writeJson(directory: string, data: object): string {
  const json = JSON.stringify(data);
  const digest = createHash('sha256').update(json).digest('base64url');
  writeFileSync(join(directory, digest + '.json'), json);
  return digest;
}

export function withTranslationChunks(
  config: NextConfig,
  options: v.InferInput<typeof optionsSchema>
): NextConfig {
  const result = v.safeParse(optionsSchema, options);
  if (!result.success)
    fail(
      'Invalid withTranslationChunks option',
      v.getDotPath(result.issues[0]) ?? 'options'
    );
  const { manifestPath, autoInject } = result.output;
  const app = appDirectory(manifestPath);
  const turbopack = config.turbopack;
  const rules = { ...turbopack?.rules };
  if (autoInject) {
    let glob = '*.{js,jsx,ts,tsx}';
    while (Object.hasOwn(rules, glob)) glob = glob.replace('*.{', '*.{js,');
    rules[glob] = [
      {
        condition: {
          all: [
            'production',
            { not: 'foreign' },
            { not: 'browser' },
            { path: /(?:^|\/)(?:page|layout)\.[jt]sx?$/ },
          ],
        },
        loaders: [
          {
            loader: join(distDir, 'plugin/chunks/segmentLoader.js'),
            options: {
              app,
              ...(config.pageExtensions
                ? { pageExtensions: config.pageExtensions }
                : {}),
            },
          },
        ],
      },
    ];
  }
  const pattern = '*.{js,jsx,ts,tsx,mjs,mts}';
  const existing = turbopack?.rules?.[pattern];
  const wrapped = withTranslationEvidence(
    {
      ...config,
      turbopack: {
        ...turbopack,
        rules: {
          ...rules,
          [pattern]: [
            ...(existing
              ? Array.isArray(existing)
                ? existing
                : [existing]
              : []),
            {
              condition: {
                all: [
                  'production',
                  'browser',
                  { not: 'foreign' },
                  { content: /\bimport\s*\(/ },
                ],
              },
              loaders: [join(distDir, 'plugin/chunks/loader.js')],
            },
          ],
        },
      },
    },
    {
      manifestPath,
      onReport(report, { projectDir, distDir: dist, sourceFiles }) {
        const catalogs = readCatalogs(config, projectDir);
        const routes = discoverSegments(
          projectDir,
          sourceFiles,
          config.pageExtensions
        );
        if (autoInject) enrollInjected(dist, routes);
        const paths = readOutputs(
          dist,
          projectDir,
          config.outputFileTracingRoot ?? turbopack?.root,
          routes
        );
        const hashes = new Set(
          Object.values(catalogs).flatMap((table) => Object.keys(table))
        );
        const { groups, packs } = associate(
          report,
          paths,
          hashes,
          routes.segments,
          routes.hosts
        );
        const out = join(dist, 'static/gt');
        mkdirSync(out, { recursive: true });
        const server = join(dist, 'server/gt-chunks');
        mkdirSync(server, { recursive: true });
        const locales = Object.fromEntries(
          Object.entries(catalogs).map(([locale, table]) => {
            const pick = (keys: string[]) =>
              Object.fromEntries(
                keys
                  .filter((hash) => Object.hasOwn(table, hash))
                  .map((hash) => [hash, table[hash]])
              );
            const tables = Object.fromEntries(
              [...groups].map(([id, keys]) => [id, pick(keys)])
            );
            const imports: Record<string, string> = {};
            for (const [site, keys] of packs) {
              const pack = pick(keys);
              if (Object.keys(pack).length)
                imports[site] = writeJson(out, pack);
            }
            return [locale, writeJson(server, { tables, imports })];
          })
        );
        writeFileSync(
          join(dist, 'server/gt-chunks.json'),
          JSON.stringify(locales)
        );
      },
    }
  );
  // The importing workspace package may not have its own gt-next dependency.
  return {
    ...wrapped,
    turbopack: {
      ...wrapped.turbopack,
      resolveAlias: {
        ...wrapped.turbopack?.resolveAlias,
        'gt-next/internal/_join':
          './' + projectPath(app, join(distDir, 'internal/_join.mjs')),
      },
    },
  };
}
