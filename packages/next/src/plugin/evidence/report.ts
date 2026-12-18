import { lstatSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { readText, type Site } from './manifest';
import { fail } from './scope';

type Reader = { kind: Site['kind'] | 'unknown'; hash: string };

function add(readers: Map<string, Reader>, site: Site, kind: Reader['kind']) {
  for (const hash of site.hashes) readers.set(kind + hash, { kind, hash });
}

function scan(
  directory: string,
  dist: string,
  markers: Map<string, Site>,
  seen: Set<string>
) {
  const chunks = new Map<string, Reader[]>();
  for (const name of readdirSync(join(dist, directory), {
    recursive: true,
    encoding: 'utf8',
  }).sort()) {
    if (!name.endsWith('.js')) continue;
    const file = directory + '/' + name.split(sep).join('/');
    const path = join(dist, file);
    if (!lstatSync(path).isFile()) continue;
    const code = readText(path);
    const readers = new Map<string, Reader>();
    // A bare reserved prefix indicates a malformed or rewritten read.
    for (const [, token] of code.matchAll(
      /\bglobalThis\.(GTE1_[\w$]*)|GTE1_/g
    )) {
      const site = token && markers.get(token);
      if (!site) fail('Stale or foreign translation evidence', file);
      seen.add(site.id);
      add(readers, site, site.kind);
    }
    if (readers.size) chunks.set(file, [...readers.values()]);
  }
  return chunks;
}

export function collectReport(
  dist: string,
  markers: Map<string, Site>,
  serverOnly: Set<string>
) {
  const browserSites = new Set<string>();
  const serverSites = new Set<string>();
  const client = scan('static/chunks', dist, markers, browserSites);
  const server = scan('server', dist, markers, serverSites);
  const fallback = new Map<string, Reader>();
  for (const site of markers.values()) {
    if (site.kind === 'deferred') add(fallback, site, 'deferred');
    else if (
      !browserSites.has(site.id) &&
      !(serverOnly.has(site.id) && serverSites.has(site.id))
    )
      add(fallback, site, 'unknown');
  }
  return { client, server, fallback: [...fallback.values()] };
}
