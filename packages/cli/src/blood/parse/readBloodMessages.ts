import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { tagged } from './tagged.js';
import type { Updates } from 'generaltranslation';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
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
import { validateBindings, type InlineMethod } from './inlineMethod.js';

export type BloodMessage = {
  name?: string;
  source: string;
  file: string;
  line: number;
  update: Updates[number];
  rich: boolean;
  inline?: InlineMethod['inline'];
  branches?: string[];
  fractional?: boolean;
  deferred?: boolean;
  tag?: ReturnType<typeof tagged>;
};

const exclude = [
  '!**/{node_modules,vendor,build,dist,std,std-store,test,tests,.blood}/**',
  '!**/{package,workspace,gt_generated,test,tests,*_test,*_tests,test_*}.blood',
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
  includeSourceCode: boolean,
  combineMethods = false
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
    if (
      !code.includes('messages') &&
      !code.includes('Messages') &&
      !/\bt[".]/.test(code)
    )
      continue;
    const lines = includeSourceCode ? code.split('\n') : undefined;
    let line = 1;
    let nextLine = code.indexOf('\n');
    try {
      for (const site of findBloodMessages(file, code)) {
        const { start, end, name, texts } = site;
        while (nextLine >= 0 && nextLine < start) {
          line++;
          nextLine = code.indexOf('\n', nextLine + 1);
        }
        const metadata = { ...site.metadata, filePaths: [file] };
        if (texts.length > 1) metadata.staticId = `${file}:${start}`;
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
        for (const [index, source] of texts.entries()) {
          const tag = site.tags?.[index];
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
          let rich = site.rich;
          if (site.bindings) {
            try {
              validateBindings(tree, site.bindings, site.branches, site.links);
            } catch (error) {
              throw bloodError(
                file,
                code,
                start,
                formatDiagnosticErrorDetails(error) ??
                  'Invalid Blood message arguments'
              );
            }
          }
          if (typeof tree !== 'string')
            forEachPlaceholder(tree, (node) => {
              if (
                site.fractional &&
                node[0] === 'count' &&
                (node[1] === 'date' ||
                  node[1] === 'time' ||
                  node[1] === 'selectordinal')
              ) {
                throw bloodError(
                  file,
                  code,
                  start,
                  `A fractional Blood count cannot be used for ${node[1]}`,
                  'Supply a separate integer argument for this placeholder'
                );
              }
              if (node[1] === 'tag') {
                if (!name && !site.rich)
                  throw bloodError(
                    file,
                    code,
                    start,
                    'This Blood message contains a tag',
                    'Use messages.T or a bound translator’s rich method for rich text'
                  );
                rich = true;
              } else if (!name && !tag)
                throw bloodError(
                  file,
                  code,
                  start,
                  `Inline Blood message has a variable "${node[0]}"`,
                  'Move the message into an @derive(gt.Messages) field to generate a typed function'
                );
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
            ...(site.inline && { inline: site.inline }),
            ...(site.branches && { branches: site.branches }),
            ...(site.fractional && { fractional: true }),
            ...(tag && { tag }),
            ...(site.deferred && { deferred: true }),
          };
          if (name) {
            const previous = names.get(name);
            if (!previous) names.set(name, message);
            else if (
              !site.inline ||
              site.inline !== previous.inline ||
              site.fractional !== previous.fractional ||
              source !== previous.source
            ) {
              throw bloodError(
                file,
                code,
                start,
                `Duplicate Blood message field "${name}", first declared at ${previous.file}:${previous.line}`,
                'Use one template per method and unique names across @derive(gt.Messages) fields'
              );
            } else if (combineMethods) {
              dedupeUpdates([previous.update, update]);
              continue;
            }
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
  patterns?: string[]
): Promise<BloodMessage[]> {
  const { messages, errors } = await scan(patterns, false, true);
  if (errors.length)
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'Could not extract Blood messages',
        details: errors,
      })
    );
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
