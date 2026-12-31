import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Tagged } from './tagged.js';
import type { Updates } from 'generaltranslation';
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import { icuToMessage } from '@generaltranslation/icu/convert';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import {
  hashUpdate,
  dedupeUpdates,
  linkDeriveUpdates,
} from '../../extraction/postProcess.js';
import { existsSync } from 'node:fs';
import fg from 'fast-glob';
import { bloodSourcePlan } from './manifest.js';
import { SURROUNDING_LINE_COUNT } from '../../utils/constants.js';
import { validateSource } from '../generate/catalog.js';
import { bloodError, BloodSourceError } from './tokens.js';
import { findBloodMessages } from './findBloodMessages.js';

export type BloodMessage = {
  name?: string;
  source: string;
  file: string;
  line: number;
  update: Updates[number];
  rich: boolean;
  tag?: Tagged;
};

const exclude = [
  '!**/{node_modules,vendor,build,dist,std,std-store,tests,.blood}/**',
  '!**/{package,gt_generated,tests,*_test,*_tests,*_spec}.blood',
];

type SourcePlan = ReturnType<typeof bloodSourcePlan>;

function sourceFiles(patterns: string[] | undefined, plan: SourcePlan) {
  const { root } = plan;
  const cwd = process.cwd();
  const packages = new Map<string, boolean>([[cwd, true]]);
  function belongsToApp(dir: string): boolean {
    const cached = packages.get(dir);
    if (cached !== undefined) return cached;
    const parent = path.dirname(dir);
    const included =
      parent !== dir &&
      !existsSync(path.join(dir, 'package.blood')) &&
      belongsToApp(parent);
    packages.set(dir, included);
    return included;
  }
  const files = fg.sync([...(patterns ?? ['**/*.blood']), ...exclude], {
    cwd: patterns ? cwd : root,
    absolute: true,
    followSymbolicLinks: false,
  });
  return files
    .map((file) => path.resolve(file))
    .filter((file) => {
      if (!file.endsWith('.blood')) return false;
      const relative = path.relative(cwd, file);
      if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
        return !!patterns;
      return (
        file.startsWith(root + path.sep) &&
        belongsToApp(path.dirname(file)) &&
        !plan.excludes(relative)
      );
    })
    .sort();
}

// Limit concurrent reads and consume each batch in path order.
async function* sources(files: string[]) {
  const batchSize = 32;
  for (let i = 0; i < files.length; i += batchSize) {
    yield* await Promise.all(
      files.slice(i, i + batchSize).map(async (filename) => ({
        filename,
        code: await readFile(filename, 'utf8'),
      }))
    );
  }
}

async function scan(
  patterns: string[] | undefined,
  includeSourceCode: boolean,
  validate: boolean,
  plan: SourcePlan
) {
  const messages: BloodMessage[] = [];
  const errors: string[] = [];
  const names = new Map<string, BloodMessage>();
  const ids = new Map<string, string>();
  const inlineHashes = new Map<string, string>();
  const cwd = process.cwd();
  const files = sourceFiles(patterns, plan);

  for await (const { filename, code } of sources(files)) {
    const file = path.relative(cwd, filename).split(path.sep).join('/');
    if (!code.includes('Messages') && !/\bt\b/.test(code)) continue;
    const lines = includeSourceCode ? code.split('\n') : undefined;
    let line = 1;
    let nextLine = code.indexOf('\n');
    try {
      for (const site of findBloodMessages(file, code)) {
        const { start, end, name, variants } = site;
        while (nextLine >= 0 && nextLine < start) {
          line++;
          nextLine = code.indexOf('\n', nextLine + 1);
        }
        const metadata = { ...site.metadata, filePaths: [file] };
        if (variants.length > 1) metadata.staticId = `${file}:${start}`;
        if (lines) {
          const last = line + code.slice(start, end).split('\n').length - 1;
          metadata.sourceCode = {
            [file]: [
              {
                before: lines
                  .slice(
                    Math.max(0, line - 1 - SURROUNDING_LINE_COUNT),
                    line - 1
                  )
                  .join('\n'),
                target: lines.slice(line - 1, last).join('\n'),
                after: lines
                  .slice(last, last + SURROUNDING_LINE_COUNT)
                  .join('\n'),
              },
            ],
          };
        }
        const siteHashes = new Set<string>();
        for (const { source, tag } of variants) {
          let tree;
          try {
            // Text without ICU syntax is already a canonical message tree.
            tree = /['{<]/.test(source) ? icuToMessage(source).tree : source;
          } catch (error) {
            throw bloodError(
              file,
              code,
              start,
              'Invalid ICU string in Blood message',
              undefined,
              formatDiagnosticErrorDetails(error)
            );
          }
          let rich = false;
          if (name && typeof tree !== 'string')
            forEachPlaceholder(tree, (node) => {
              if (node[1] === 'tag') rich = true;
            });
          const update: Updates[number] = {
            dataFormat: 'MESSAGE_TREE',
            source: tree,
            metadata: structuredClone(metadata),
          };
          // Only fields can carry context or limits that change a text's hash.
          const cached = name ? undefined : inlineHashes.get(source);
          const hash = cached ?? hashUpdate(update);
          if (!name && !cached) inlineHashes.set(source, hash);
          update.metadata.hash = hash;
          // Combinations of one derived message can spell the same text.
          if (siteHashes.has(hash)) delete update.metadata.sourceCode;
          siteHashes.add(hash);
          if (metadata.id) {
            const previous = ids.get(metadata.id);
            if (previous && previous !== hash)
              throw bloodError(
                file,
                code,
                start,
                `Blood message id "${metadata.id}" identifies two different messages`
              );
            ids.set(metadata.id, hash);
          }
          const message: BloodMessage = {
            name,
            file,
            line,
            source,
            update,
            rich,
            ...(tag && { tag }),
          };
          if (name) {
            const functions = rich ? [name, name + '_links'] : [name];
            for (const key of functions) {
              const previous = names.get(key);
              if (!previous) continue;
              const conflict =
                previous.name === name
                  ? `Duplicate Blood message field "${name}"`
                  : `"${key}" is reserved for typed tag bindings`;
              throw bloodError(
                file,
                code,
                start,
                `${conflict}, first declared at ${previous.file}:${previous.line}`,
                'Use unique names across @derive(gt.Messages) fields and their generated helpers'
              );
            }
            for (const key of functions) names.set(key, message);
          }
          try {
            if (validate) validateSource(message);
          } catch (error) {
            errors.push(
              bloodError(
                file,
                code,
                start,
                `Cannot compile Blood message ${JSON.stringify(name ?? source)}`,
                'Correct the message or its field name, then run the command again',
                formatDiagnosticErrorDetails(error)
              ).message
            );
            continue;
          }
          messages.push(message);
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  linkDeriveUpdates(messages.map(({ update }) => update));
  return { messages, errors };
}

/** The generator needs every field, even when two functions share a translation. */
export async function readBloodMessages(
  patterns?: string[],
  plan = bloodSourcePlan()
): Promise<BloodMessage[]> {
  const { messages, errors } = await scan(patterns, false, false, plan);
  if (errors.length) throw new BloodSourceError(errors.join('\n'));
  return messages;
}

export async function createBloodInlineUpdates(
  patterns: string[] | undefined,
  includeSourceCode: boolean,
  preserveOccurrences: boolean
) {
  let plan: SourcePlan;
  try {
    plan = bloodSourcePlan();
  } catch (error) {
    if (!(error instanceof BloodSourceError)) throw error;
    return { updates: [], errors: [error.message], warnings: [] };
  }
  const { messages, errors } = await scan(
    patterns,
    includeSourceCode,
    true,
    plan
  );
  const updates = messages.map(({ update }) => update);
  if (!preserveOccurrences) {
    mergeSharedMetadata(updates);
    dedupeUpdates(updates);
  }
  return { updates, errors, warnings: [] };
}

// Only requires_review: true changes a hash, so an opt-out can share one with
// a use that inherits the project default. The default wins for both.
function mergeSharedMetadata(updates: Updates) {
  const groups = new Map<string, Updates>();
  for (const update of updates) {
    const hash = update.metadata.hash;
    if (!hash) continue;
    const group = groups.get(hash);
    if (group) group.push(update);
    else groups.set(hash, [update]);
  }
  for (const group of groups.values()) {
    if (group.length === 1) continue;
    // dedupeUpdates retains the first occurrence, but the upload has only one slot per hash.
    const first = group[0]!.metadata;
    if (group.some(({ metadata }) => metadata.requiresReview === undefined))
      delete first.requiresReview;
    for (const key of ['id', 'staticId'] as const) {
      const values = new Set(group.map(({ metadata }) => metadata[key]));
      values.delete(undefined);
      if (values.size === 1) first[key] = [...values][0];
      else delete first[key];
    }
  }
}
