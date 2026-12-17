import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { runInNewContext } from 'node:vm';
import { addEntry, delivery, type Delivery } from './associate';
import type { discoverSegments } from './segments';

function getPath(map: Map<string, Delivery>, key: string) {
  const result = map.get(key) ?? delivery();
  map.set(key, result);
  return result;
}

const chunkName = /"(static\/chunks\/[^"]+\.js)"/g;

// Next 16.5.1 emits calls to context.A(loaderId) and a loader factory containing the entire synchronous chunk group.
export function recordImports(
  code: string,
  calls: Map<string, Delivery>,
  loads: Map<string, Set<string>>,
  paths: Map<string, Delivery>
) {
  for (const match of code.matchAll(
    /(?:"(gt_[a-f0-9]{24})",)?(?<![\w$])[\w$]+\.A\((\d+)\)/g
  )) {
    // Every call captures a loader ID, even if the import site prefix is absent.
    const call = getPath(calls, match[2]!);
    if (match[1]) call.sites.add(match[1]);
    else call.uncovered = true;
  }
  // Computed imports share loader IDs with literal imports but bypass joinChunk.
  for (const map of code.matchAll(
    /\.f\(\[((?:[^"\]]|"(?:[^"\\]|\\.)*")*)\]/g
  )) {
    // The capture contains the alternating request and loader ID pairs.
    for (const pair of map[1]!.matchAll(/"(?:[^"\\]|\\.)*",(\d+)/g)) {
      // The loader ID is the only capture.
      getPath(calls, pair[1]!).uncovered = true;
    }
  }
  // Evidence of any other loader for the same file wins over a recognized site.
  const unrecognized = code.replace(
    /,(\d+),[\w$]+=>\{[\w$]+\.v\([\w$]+=>Promise\.all\(\[([^;]*?)\]\.map\([\w$]+=>[\w$]+\.l\([\w$]+\)\)\)/g,
    (_match, id: string, files: string) => {
      const group = loads.get(id) ?? new Set<string>();
      // Each chunkName match captures the quoted chunk path.
      for (const match of files.matchAll(chunkName)) group.add(match[1]!);
      loads.set(id, group);
      return '';
    }
  );
  // The same required path capture identifies chunks outside known loader groups.
  for (const match of unrecognized.matchAll(chunkName))
    getPath(paths, match[1]!).uncovered = true;
}

type Manifest = { entryJSFiles: Record<string, string[]> };

// Next can infer a workspace root above projectDir without exposing it in the original config.
export function projectEntry(
  key: string,
  project: string,
  root: string | undefined
) {
  key = key.replaceAll('\\', '/');
  if (!key.startsWith('[project]/')) return '';
  const file = key.slice('[project]/'.length);
  if (root) {
    const prefix = relative(root, project).split(sep).join('/');
    if (!prefix) return file;
    return file.startsWith(prefix + '/') ? file.slice(prefix.length + 1) : '';
  }
  const dir = project.split(sep).join('/');
  let result = '';
  for (const match of file.matchAll(/(?:^|\/)(?=(?:src\/)?app\/)/g)) {
    const prefix = file.slice(0, match.index);
    if (prefix && !dir.endsWith('/' + prefix)) continue;
    if (result) return '';
    result = file.slice(prefix ? prefix.length + 1 : 0);
  }
  return result;
}

export function readOutputs(
  dist: string,
  project: string,
  root: string | undefined,
  { segments, hosts, entries }: ReturnType<typeof discoverSegments>
) {
  const paths = new Map<string, Delivery>();
  const calls = new Map<string, Delivery>();
  const loads = new Map<string, Set<string>>();
  const app = join(dist, 'server/app');
  for (const name of readdirSync(app, { recursive: true, encoding: 'utf8' })) {
    if (
      !name.endsWith('_client-reference-manifest.js') ||
      !lstatSync(join(app, name)).isFile()
    )
      continue;
    // These are trusted Next build artifacts, with shared strings and arrays in an IIFE.
    const context = { __RSC_MANIFEST: {} as Record<string, Manifest> };
    runInNewContext(readFileSync(join(app, name), 'utf8'), context);
    for (const { entryJSFiles } of Object.values(context.__RSC_MANIFEST)) {
      for (const [key, files] of Object.entries(entryJSFiles)) {
        const entry = projectEntry(key, project, root);
        const known = !entry.includes('/@') || entries.has(entry);
        for (const file of files)
          addEntry(
            getPath(
              paths,
              file.replaceAll('\\', '/').replace(/^\/?_next\//, '')
            ),
            known ? entry : '',
            segments,
            hosts
          );
      }
    }
  }
  for (const name of readdirSync(join(dist, 'static/chunks'), {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!name.endsWith('.js')) continue;
    const file = join(dist, 'static/chunks', name);
    if (!lstatSync(file).isFile()) continue;
    const code = readFileSync(file, 'utf8');
    recordImports(code, calls, loads, paths);
  }
  for (const [id, files] of loads) {
    const call = calls.get(id);
    for (const file of files) {
      const path = getPath(paths, file);
      if (!call || call.uncovered) path.uncovered = true;
      else for (const site of call.sites) path.sites.add(site);
    }
  }
  return paths;
}
