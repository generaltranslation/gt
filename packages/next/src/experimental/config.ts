import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { describeConfigIssues } from 'generaltranslation/config-schema';
// oxlint-disable-next-line no-restricted-imports -- validated only while loading next.config
import {
  array,
  function as func,
  object,
  picklist,
  record,
  safeParse,
  string,
  unknown,
} from 'valibot';
import { createGtNextPluginDiagnostic } from '../errors/diagnostics';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { distDir } from '../plugin/nodeCompat';
import { associate, type Inventory } from '../plugin/chunks/associate';
import { readOutputs } from '../plugin/chunks/outputs';

type Options = {
  /** Project-relative App Router entries with an authored segment, without extensions. */
  segments: string[];
  inventory: Inventory;
  /** The same complete, immutable locale catalogs used by loadTranslations. */
  catalogs: TranslationsSnapshot;
};

const optionsSchema = object({
  segments: array(string()),
  inventory: object({
    client: func(),
    server: array(
      object({
        hash: string(),
        kind: picklist(['direct', 'deferred', 'unknown']),
      })
    ),
  }),
  catalogs: record(string(), record(string(), unknown())),
});

export function withTranslationChunks(
  config: NextConfig,
  options: Options
): NextConfig {
  const result = safeParse(optionsSchema, options);
  if (!result.success) {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        ...describeConfigIssues(
          result.issues,
          'The withTranslationChunks() configuration'
        ),
      })
    );
  }
  const { segments, inventory, catalogs } = options;
  const turbopack = config.turbopack;
  const pattern = '*.{js,jsx,ts,tsx,mjs,mts}';
  const existing = turbopack?.rules?.[pattern];
  return {
    ...config,
    turbopack: {
      ...turbopack,
      rules: {
        ...turbopack?.rules,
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
    compiler: {
      ...config.compiler,
      async runAfterProductionCompile(meta) {
        await config.compiler?.runAfterProductionCompile?.(meta);
        const { projectDir, distDir: dist } = meta;
        const ids = new Set(segments);
        const { readers, paths } = readOutputs(
          dist,
          projectDir,
          config.outputFileTracingRoot ?? turbopack?.root,
          ids,
          inventory
        );
        const hashes = new Set(
          Object.values(catalogs).flatMap((table) => Object.keys(table))
        );
        const { groups, packs } = associate(
          readers,
          inventory.server,
          paths,
          hashes,
          ids
        );
        const out = join(dist, 'static/gt');
        mkdirSync(out, { recursive: true });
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
            const imports = Object.fromEntries(
              [...packs].map(([site, keys]) => {
                const json = JSON.stringify(pick(keys));
                const digest = createHash('sha256')
                  .update(json)
                  .digest('base64url');
                writeFileSync(join(out, digest + '.json'), json);
                return [site, digest];
              })
            );
            return [locale, { tables, imports }];
          })
        );
        writeFileSync(
          join(dist, 'server/gt-chunks.json'),
          JSON.stringify(locales)
        );
      },
    },
  };
}
