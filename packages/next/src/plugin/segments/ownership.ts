import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hash } from 'gt-i18n/internal';
import type { SegmentId } from '../../utils/types';
import { getNextVersion } from '../getStableNextVersionInfo';
import { clientChunks, type ChunkHashes } from './clientChunks';
import { clientReferences } from './clientReferences';
import { serverSegments, type SegmentPaths } from './serverSegments';

export type HashesBySegment = Readonly<Record<SegmentId, readonly Hash[]>>;

function collect(
  distDir: string,
  paths: SegmentPaths,
  chunks: ChunkHashes
): HashesBySegment {
  const read = (file: string) => readFileSync(join(distDir, file), 'utf8');
  const routes: Record<string, string> = JSON.parse(
    read('server/app-paths-manifest.json')
  );
  const build = JSON.parse(read('build-manifest.json'));
  assert(build.chunkLoadingGlobal === 'TURBOPACK');
  for (const route of Object.keys(build.pagesChunkGroupBootstrapParams)) {
    if (route.endsWith('/page')) assert(Object.hasOwn(routes, route));
  }
  const { modules, byModule, excluded, ambiguous } = clientChunks(
    distDir,
    chunks
  );
  const owners = new Map<string, Set<SegmentId>>();
  const segments = serverSegments(distDir, paths);
  const prefix =
    ['[project]', paths.projectPrefix].filter(Boolean).join('/') + '/';

  for (const files of [
    build.rootMainFiles,
    ...Object.values<string[]>(build.pages),
  ]) {
    for (const file of files) excluded.add(file);
  }
  for (const page of Object.values(routes)) {
    assert(
      page.startsWith('app/') &&
        !page.includes('\\') &&
        !page.split('/').includes('..')
    );
    if (!page.endsWith('/page.js')) continue;
    const base = 'server/' + page.slice(0, -3);
    const loadable: Record<string, { files: string[] }> = JSON.parse(
      read(base + '/react-loadable-manifest.json')
    );
    for (const { files } of Object.values(loadable))
      for (const file of files) excluded.add(file);
    const { entries, modules: direct } = clientReferences(
      read(base + '_client-reference-manifest.js')
    );
    const listed = new Set([...entries.values()].flat());
    for (const moduleId of direct) {
      const file = byModule.get(moduleId);
      if (file && !listed.has(file)) excluded.add(file);
    }
    const ids = segments(page);
    const route = paths.appDir + page.slice(3, -3);
    assert(
      entries.has(prefix + route) ||
        page === 'app/_global-error/page.js' ||
        page === 'app/_not-found/page.js'
    );
    for (const [name, files] of entries) {
      const id = name.startsWith(prefix)
        ? name.slice(prefix.length)
        : undefined;
      for (const file of files) {
        assert(Object.hasOwn(chunks, file));
        if (!modules.has(file)) continue;
        // Lists are cumulative: an unmarked descendant may reuse its parent's file.
        if (
          !id ||
          !ids.has(id) ||
          modules.get(file)?.some((moduleId) => !direct.has(moduleId))
        ) {
          excluded.add(file);
          continue;
        }
        const ownersForFile = owners.get(file) ?? new Set<SegmentId>();
        ownersForFile.add(id);
        owners.set(file, ownersForFile);
      }
    }
  }

  const candidates = new Map<SegmentId, Set<Hash>>();
  for (const [file, entries] of Object.entries(chunks)) {
    const ids = owners.get(file);
    for (const { hash, type } of entries) {
      if (
        !ids ||
        excluded.has(file) ||
        (type !== 'T_COMPONENT' && type !== 'T_FUNCTION')
      ) {
        ambiguous.add(hash);
        continue;
      }
      for (const id of ids) {
        const hashes = candidates.get(id) ?? new Set<Hash>();
        hashes.add(hash);
        candidates.set(id, hashes);
      }
    }
  }
  const result: Record<SegmentId, Hash[]> = {};
  for (const id of [...candidates.keys()].sort()) {
    const hashes = [...candidates.get(id)!]
      .filter((hash) => !ambiguous.has(hash))
      .sort();
    if (hashes.length) result[id] = hashes;
  }
  return result;
}

export function writeSegmentHashes(
  distDir: string,
  paths: SegmentPaths | undefined,
  chunks: ChunkHashes
): HashesBySegment {
  let hashesBySegment: HashesBySegment = {};
  try {
    if (paths && getNextVersion() === '16.5.1')
      hashesBySegment = collect(distDir, paths, chunks);
  } catch {
    // Missing files or an unknown private Next format invalidate the proof for the entire build.
  }
  writeFileSync(
    join(distDir, 'server/gt-segment-hashes.json'),
    JSON.stringify(hashesBySegment)
  );
  return hashesBySegment;
}
