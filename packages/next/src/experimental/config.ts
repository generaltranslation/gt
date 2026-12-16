import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import { describeConfigIssues } from 'generaltranslation/config-schema';
// oxlint-disable-next-line no-restricted-imports -- validated only while loading next.config
import {
  array,
  custom,
  type InferInput,
  pipe,
  object,
  record,
  safeParse,
  string,
} from 'valibot';
import { createGtNextPluginDiagnostic } from '../errors/diagnostics';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { distDir } from '../plugin/nodeCompat';
import { withTranslationEvidence } from './evidence';
import { associate } from '../plugin/chunks/associate';
import { readOutputs } from '../plugin/chunks/outputs';

function writeJson(directory: string, data: object): string {
  const json = JSON.stringify(data);
  const digest = createHash('sha256').update(json).digest('base64url');
  writeFileSync(join(directory, digest + '.json'), json);
  return digest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// JSON.stringify silently drops functions and converts non-finite numbers to null.
function isJson(value: unknown, parents: Set<object>): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return true;
  if (typeof value === 'number')
    return Number.isFinite(value) && !Object.is(value, -0);
  const array = Array.isArray(value);
  if (!array && !isRecord(value)) return false;
  if (parents.has(value)) return false;
  parents.add(value);
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  let index = 0;
  for (const key of keys) {
    if (array && key === 'length') continue;
    if (typeof key !== 'string' || (array && key !== String(index++)))
      return false;
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !isJson(field.value, parents)) return false;
  }
  parents.delete(value);
  return true;
}

const optionsSchema = object({
  /** Project-relative App Router entries with an authored segment, without extensions. */
  segments: array(string()),
  /** The same complete, immutable locale catalogs used by loadTranslations. */
  catalogs: pipe(
    custom<TranslationsSnapshot>(isRecord),
    record(
      string(),
      custom<TranslationsSnapshot[string]>(
        (table) => isRecord(table) && isJson(table, new Set()),
        'Expected a plain table of JSON translation values'
      )
    )
  ),
});

export function withTranslationChunks(
  config: NextConfig,
  options: InferInput<typeof optionsSchema> &
    Omit<Parameters<typeof withTranslationEvidence>[1], 'onReport'>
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
  const { segments, catalogs, manifestPath, sourceDirs, root } = options;
  const turbopack = config.turbopack;
  const pattern = '*.{js,jsx,ts,tsx,mjs,mts}';
  const existing = turbopack?.rules?.[pattern];
  return withTranslationEvidence(
    {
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
    },
    {
      root,
      manifestPath,
      sourceDirs,
      onReport(report, { projectDir, distDir: dist }) {
        const ids = new Set(segments);
        const paths = readOutputs(
          dist,
          projectDir,
          config.outputFileTracingRoot ?? turbopack?.root,
          ids
        );
        const hashes = new Set(
          Object.values(catalogs).flatMap((table) => Object.keys(table))
        );
        const { groups, packs } = associate(report, paths, hashes, ids);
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
            const imports = Object.fromEntries(
              [...packs].map(([site, keys]) => [
                site,
                writeJson(out, pick(keys)),
              ])
            );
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
}
