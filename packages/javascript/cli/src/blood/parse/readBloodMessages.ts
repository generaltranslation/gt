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
import { matchFiles } from '../../fs/matchFiles.js';
import { SURROUNDING_LINE_COUNT } from '../../utils/constants.js';
import { validateSource } from '../generate/catalog.js';
import { bloodError } from './tokens.js';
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
  '!**/{node_modules,vendor,build,dist,std,std-store,test,tests,.blood}/**',
  '!**/{package,workspace,gt_generated,test,tests,*_test,*_tests,*_spec,test_*}.blood',
];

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
  includeSourceCode: boolean
) {
  const messages: BloodMessage[] = [];
  const errors: string[] = [];
  const names = new Map<string, BloodMessage>();
  const ids = new Map<string, string>();
  const inlineHashes = new Map<string, string>();
  const cwd = process.cwd();
  const files = matchFiles(cwd, [...(patterns ?? ['**/*.blood']), ...exclude])
    .filter((file) => file.endsWith('.blood'))
    .sort();

  for await (const { filename, code } of sources(files)) {
    const file = path.relative(cwd, filename);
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
            metadata: { ...metadata },
          };
          // Only fields can carry context or limits that change a text's hash.
          const cached = name ? undefined : inlineHashes.get(source);
          const hash = cached ?? hashUpdate(update);
          if (!name && !cached) inlineHashes.set(source, hash);
          update.metadata.hash = hash;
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

// Extraction errors already include the source location and a suggested fix.
export class BloodSourceError extends Error {}

/** The generator needs every field, even when two functions share a translation. */
export async function readBloodMessages(
  patterns?: string[]
): Promise<BloodMessage[]> {
  const { messages, errors } = await scan(patterns, false);
  if (errors.length) throw new BloodSourceError(errors.join('\n'));
  return messages;
}

export async function createBloodInlineUpdates(
  patterns: string[] | undefined,
  includeSourceCode: boolean,
  preserveOccurrences: boolean
) {
  const { messages, errors } = await scan(patterns, includeSourceCode);
  const updates: Updates = [];
  for (const message of messages) {
    try {
      validateSource(message);
      updates.push(message.update);
    } catch (error) {
      errors.push(
        `${message.file}:${message.line} (${message.name ?? message.source}) ${formatDiagnosticErrorDetails(error) ?? String(error)}`
      );
    }
  }
  if (!preserveOccurrences) dedupeUpdates(updates);
  return { updates, errors, warnings: [] };
}
