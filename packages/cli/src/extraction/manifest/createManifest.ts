import fs from 'node:fs';
import { sep } from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  takeFileReads,
  traceReads,
} from '../../react/jsx/utils/crossFileReads.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../types/parsing.js';
import { hashStringSync, hashText } from '../../utils/hash.js';
import { type findSources, sourcePath } from './scope.js';
import { extractSites } from './sites.js';

export const manifestFormat = 'gt-extract-manifest';

export async function createManifest(
  { root, sources, scope }: ReturnType<typeof findSources>,
  options: ParsingConfigOptions,
  flags: ResolvedGTParsingFlags
) {
  takeFileReads();
  // TypeScript removes the BOM, so parse the same text and restore original offsets in the manifest.
  const byteOrderMarks = new Map<string, boolean | 'changed'>();
  traceReads(true, (file, source) => {
    const bom = source.startsWith('\uFEFF');
    const previous = byteOrderMarks.get(file);
    byteOrderMarks.set(
      file,
      previous === undefined || previous === bom ? bom : 'changed'
    );
    return bom ? source.slice(1) : source;
  });
  const results = await extractSites(sources, options, flags).finally(() => {
    traceReads(false);
  });
  const { hashes } = takeFileReads();
  const selected = new Set(sources);
  const ids = new Set<string>();
  const files = [...results].map(([file, { sites, diagnostics }]) => {
    const path = sourcePath(root, file);
    const unread = diagnostics.some(({ code }) => code === 'read-error');
    if (!unread && fs.realpathSync(file) !== file)
      throw new Error(
        createDiagnosticMessage({
          whatHappened: 'Unsupported symbolic link in translation sources',
          details: path,
        })
      );
    const source = unread ? '' : fs.readFileSync(file, 'utf8');
    const digest = unread ? null : hashStringSync(source);
    const bom = source.startsWith('\uFEFF');
    const scanned = bom ? hashStringSync(source.slice(1)) : digest;
    if (
      scanned &&
      (byteOrderMarks.get(file) !== bom ||
        hashes[file]?.some((hash) => !scanned.startsWith(hash)))
    ) {
      throw new Error(
        createDiagnosticMessage({
          whatHappened: 'A source file changed during extraction',
          details: path,
          fix: 'Run the command again on a stable copy',
        })
      );
    }
    if (bom) {
      for (const span of [...sites, ...diagnostics]) {
        if (span.start !== undefined) span.start++;
        if (span.end !== undefined) span.end++;
      }
    }
    const unresolved = new Set(
      diagnostics
        .filter((d) => d.code === 'unresolved-reader')
        .map((d) => d.start)
    );
    return {
      path,
      digest,
      ...(!selected.has(file) && { followed: true }),
      sites: sites.map((site) => {
        const id = hashText(JSON.stringify([path, site.start, site.end]));
        if (ids.has(id)) {
          throw new Error(
            createDiagnosticMessage({
              whatHappened: 'Two translation sites have the same identifier',
              details: [path, id],
            })
          );
        }
        ids.add(id);
        const resolution =
          site.kind === 'unknown' ||
          !site.hashes.length ||
          unresolved.has(site.start)
            ? 'unknown'
            : site.hashes.length > 1
              ? 'finite'
              : 'exact';
        return { id, ...site, resolution };
      }),
      diagnostics: diagnostics.map((diagnostic) => ({
        ...diagnostic,
        message: diagnostic.message
          .replaceAll(root + sep, '')
          .split(sep)
          .join('/'),
      })),
    };
  });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const incomplete = files.some(
    ({ sites, diagnostics }) =>
      diagnostics.length > 0 ||
      sites.some((site) => site.resolution === 'unknown')
  );
  return { format: manifestFormat, version: 1, incomplete, scope, files };
}
