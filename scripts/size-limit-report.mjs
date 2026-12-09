#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const commentMarker = '<!-- gt-size-limit -->';

export function parseSizeLimitOutput(text) {
  const results = JSON.parse(text);
  if (!Array.isArray(results)) {
    throw new Error(
      `size-limit --json output is not an array: ${results?.error ?? text}`
    );
  }
  return new Map(results.map((result) => [result.name, result]));
}

export function compareSizes(base, head) {
  const names = [...new Set([...head.keys(), ...base.keys()])];
  return names.map((name) => {
    const before = base.get(name);
    const after = head.get(name);
    return {
      name,
      base: before?.size,
      head: after?.size,
      overLimit: after?.passed === false,
    };
  });
}

export function isNotable(entry) {
  return entry.overLimit || entry.base !== entry.head;
}

export function formatBytes(size) {
  if (Math.abs(size) < 1024) return `${size} B`;
  return `${Number((size / 1024).toFixed(2))} KB`;
}

function formatChange({ base, head }) {
  if (base === undefined) return 'new';
  if (head === undefined) return 'removed';
  const delta = head - base;
  if (delta === 0) return '0 B';
  const sign = delta > 0 ? '+' : '−';
  const percent =
    base === 0 ? '' : ` (${sign}${Math.abs((delta / base) * 100).toFixed(2)}%)`;
  return `${sign}${formatBytes(Math.abs(delta))}${percent} ${delta > 0 ? '🔺' : '🔽'}`;
}

function cell(size) {
  return size === undefined ? '–' : formatBytes(size);
}

export function renderSizeReport(entries, { base }) {
  const changed = entries.filter(isNotable);
  const lines = [commentMarker, '### Bundle size', ''];
  if (changed.length === 0) {
    lines.push(
      `No bundle size changes across ${entries.length} entries against base \`${base}\`.`,
      ''
    );
    return lines.join('\n');
  }
  lines.push(
    `${changed.length} of ${entries.length} entries changed against base \`${base}\`; unchanged entries are not shown.`,
    '',
    '| Entry | Base | Head | Change |',
    '| - | -: | -: | -: |'
  );
  for (const entry of changed) {
    const limit = entry.overLimit ? ' ❌ over limit' : '';
    lines.push(
      `| ${entry.name} | ${cell(entry.base)} | ${cell(entry.head)} | ${formatChange(entry)}${limit} |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

function main() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      head: { type: 'string' },
      'base-ref': { type: 'string' },
    },
  });
  if (!values.base || !values.head || !values['base-ref']) {
    throw new Error(
      'Usage: size-limit-report.mjs --base <base.json> --head <head.json> --base-ref <ref>'
    );
  }
  const head = parseSizeLimitOutput(readFileSync(values.head, 'utf8'));
  const base = parseSizeLimitOutput(readFileSync(values.base, 'utf8'));
  process.stdout.write(
    renderSizeReport(compareSizes(base, head), { base: values['base-ref'] })
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
