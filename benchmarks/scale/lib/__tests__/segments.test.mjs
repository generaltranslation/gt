import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { manualSegments } from '../manual-segments.mjs';
import { checkRendered, measurePage } from '../segment-payload.mjs';

const catalog = { a: 'Été "chaud"', b: [{ t: 'b', i: 1, c: 'Action' }] };
const canaries = { server: 'serveur', client: 'client' };

function page(...tables) {
  const rows = tables
    .map(
      (translations, i) =>
        i + ':' + JSON.stringify(['$', 'GT', null, { translations }]) + '\n'
    )
    .join('');
  const split = rows.indexOf('translations') + 3;
  const scripts = [rows.slice(0, split), rows.slice(split)]
    .map(
      (frame) =>
        `<script>self.__next_f.push([1,${JSON.stringify(frame)}])</script>`
    )
    .join('');
  return `<html lang="fr"><body><div data-bench-page="/">serveur client</div>${scripts}</body></html>`;
}

it('counts UTF-8 bytes of escaped props across Flight frames, including repeated copies', () => {
  const tables = [{ fr: {} }, catalog, { a: catalog.a }];
  const html = page(...tables);
  const expected = tables
    .map((v) =>
      JSON.stringify(v).replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    )
    .join('');
  const stats = measurePage(html, '/', catalog, canaries);
  expect(stats.keys).toEqual(new Set(['a', 'b']));
  expect(stats.translations.raw).toBe(Buffer.byteLength(expected));
  expect(stats.translations.gzip).toBe(gzipSync(expected, { level: 9 }).length);
  expect(stats.html.gzip).toBe(gzipSync(html, { level: 9 }).length);
  expect(stats.rendered).toEqual({ text: 'serveur client', searchLabels: [] });
});

it('rejects a missing or reordered search translation even when text and delivered keys pass', () => {
  const labelsByHash = { a: 'Chercher', b: 'Filtrer' };
  function snapshot(entries, labels) {
    const inputs = labels
      .map((label) => `<input type="search" aria-label="${label}">`)
      .join('');
    const html = page(entries).replace('</div>', inputs + '</div>');
    return measurePage(html, '/', labelsByHash, canaries);
  }
  const full = snapshot({ fr: labelsByHash }, ['Chercher', 'Filtrer']);
  const fallback = snapshot({ b: labelsByHash.b }, ['Search', 'Filtrer']);
  expect(fallback.keys.size).toBeLessThan(full.keys.size);
  expect(fallback.rendered.text).toBe(full.rendered.text);
  for (const result of [
    fallback,
    snapshot(labelsByHash, ['Filtrer', 'Chercher']),
  ]) {
    expect(() => checkRendered(result.rendered, full.rendered, '/')).toThrow(
      /Search labels/
    );
  }
});

it.each([
  ['--profile', '2k'],
  ['--requests', '1.5'],
  ['--requests', ''],
])('reports invalid %s %s without an assertion trace', (flag, value) => {
  const run = spawnSync(
    process.execPath,
    [join(import.meta.dirname, '../../segments.mjs'), flag, value],
    { encoding: 'utf8' }
  );
  expect(run.status).toBe(1);
  expect(run.stdout).toBe('');
  expect(run.stderr).toContain('Invalid segment benchmark options');
  expect(run.stderr).toContain(flag);
  expect(run.stderr).not.toMatch(/ERR_ASSERTION|\n\s+at /);
});

it('rejects wrong routes, missing payloads, and unexpected messages', () => {
  expect(() =>
    measurePage(page({ fr: catalog }), '/other', catalog, canaries)
  ).toThrow(/Wrong page/);
  expect(() => measurePage(page({ fr: {} }), '/', catalog, canaries)).toThrow(
    /Missing embedded/
  );
  expect(() =>
    measurePage(page({ fr: { a: 'other' } }), '/', catalog, canaries)
  ).toThrow(/Wrong translation/);
  expect(() =>
    measurePage(page({ fr: { x: 'extra' } }), '/', catalog, canaries)
  ).toThrow(/Unknown translation/);
});

it('limits the manual control to reachable client uses, including named message references', () => {
  const root = mkdtempSync(join(tmpdir(), 'gt-manual-'));
  try {
    const file = (path, source, hashes = []) => {
      writeFileSync(join(root, path), source);
      return {
        path,
        sites: hashes.map((hash, i) => ({
          hashes: [hash],
          start: source.indexOf('msg(' + i),
        })),
      };
    };
    mkdirSync(join(root, 'app/[locale]'), { recursive: true });
    mkdirSync(join(root, 'messages'));
    const files = [
      file('app/[locale]/layout.tsx', "import { Header } from '../../Header';"),
      file('app/[locale]/page.tsx', "import { Card } from '../../Card';", [
        'server',
      ]),
      file('Header.tsx', "'use client';", ['shared']),
      file(
        'Card.tsx',
        "'use client';\nimport { Header } from './Header';\nm(labels.used)",
        ['direct']
      ),
      file(
        'messages/list.ts',
        'export const labels = {\n used: msg(0),\n unused: msg(1)\n};',
        ['label', 'unused']
      ),
    ];
    const emit = manualSegments(root, root, files, {
      shared: 'S',
      direct: 'D',
      label: 'L',
      unused: 'U',
      server: 'R',
    });
    emit('app/layout.tsx');
    emit('app/[locale]/page.tsx');
    const load = (dir) =>
      JSON.parse(readFileSync(join(root, dir, 'segment.json'), 'utf8'));
    expect(load('app')).toEqual({ shared: 'S' });
    expect(load('app/[locale]')).toEqual({ direct: 'D', label: 'L' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
