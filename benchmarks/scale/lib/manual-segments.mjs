import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';

// Only this generator guarantees literal relative imports, unique message object names
// and direct m(catalog.key) reads. This is a best-case control, not a general extractor.
export function manualSegments(auto, app, files, catalog) {
  const sources = new Map();
  const messages = new Map();
  for (const { path, sites } of files) {
    const source = readFileSync(join(auto, path), 'utf8');
    sources.set(path, { source, sites });
    if (!path.startsWith('messages/')) continue;
    const name = source.match(/export const (\w+) =/)[1];
    for (const site of sites) {
      const key = source
        .slice(source.lastIndexOf('\n', site.start) + 1, site.start)
        .trim()
        .match(/^(\w+):$/)[1];
      assert.equal(site.hashes.length, 1);
      messages.set(name + '.' + key, site.hashes[0]);
    }
  }
  function collect(file, hashes, seen) {
    if (seen.has(file)) return;
    seen.add(file);
    const { source, sites } = sources.get(file);
    if (source.startsWith("'use client'")) {
      for (const site of sites)
        for (const hash of site.hashes) hashes.add(hash);
      for (const [, key] of source.matchAll(/\bm\((\w+\.\w+)\)/g)) {
        assert(messages.has(key), 'Unknown generated message ' + key);
        hashes.add(messages.get(key));
      }
    }
    for (const [, specifier] of source.matchAll(/from '(\.[^']+)'/g)) {
      const child = posix.join(posix.dirname(file), specifier + '.tsx');
      if (sources.has(child)) collect(child, hashes, seen);
    }
  }
  const shared = new Set();
  collect('app/[locale]/layout.tsx', shared, new Set());
  return (file) => {
    const hashes = file === 'app/layout.tsx' ? shared : new Set();
    if (hashes !== shared) {
      collect(file, hashes, new Set());
      for (const h of shared) hashes.delete(h);
    }
    const entries = Array.from(hashes)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((h) => [h, catalog[h]]);
    writeFileSync(
      join(app, posix.dirname(file), 'segment.json'),
      JSON.stringify(Object.fromEntries(entries))
    );
  };
}
