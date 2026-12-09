#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Matches the heading andresz1/size-limit-action used, so open pull requests keep updating their existing comment.
export const SIZE_REPORT_HEADING = '## size-limit report 📦';

export function parseSizeLimitOutput(text, label) {
  let entries;
  try {
    entries = JSON.parse(text);
  } catch {
    throw new Error(`The ${label} size-limit output is not JSON.`);
  }
  if (!Array.isArray(entries)) {
    throw new Error(`The ${label} size-limit output is not a list of entries.`);
  }
  return entries;
}

export function compareSizes(base, head) {
  const baseByName = new Map(base.map((entry) => [entry.name, entry]));
  const headNames = new Set(head.map((entry) => entry.name));
  const rows = head.map((entry) => {
    const before = baseByName.get(entry.name);
    return {
      name: entry.name,
      base: before?.size,
      head: entry.size,
      passed: entry.passed !== false,
    };
  });
  for (const entry of base) {
    if (!headNames.has(entry.name)) {
      rows.push({
        name: entry.name,
        base: entry.size,
        head: undefined,
        passed: true,
      });
    }
  }
  return rows;
}

export function formatBytes(bytes) {
  if (Math.abs(bytes) < 1000) return `${bytes} B`;
  return `${Number((bytes / 1000).toFixed(2))} kB`;
}

function formatChange({ base, head }) {
  if (base === undefined) return 'new';
  if (head === undefined) return 'removed';
  const diff = head - base;
  const sign = diff > 0 ? '+' : '−';
  const percent =
    base === 0 ? '' : ` (${sign}${Math.abs((diff / base) * 100).toFixed(2)}%)`;
  return `${sign}${formatBytes(Math.abs(diff))}${percent} ${diff > 0 ? '🔺' : '🔽'}`;
}

function cell(text) {
  return String(text).replaceAll('|', '\\|');
}

export function renderSizeReport(rows) {
  const shown = rows.filter((row) => row.base !== row.head || !row.passed);
  const unchanged = rows.length - shown.length;
  const lines = [SIZE_REPORT_HEADING, ''];
  if (shown.length === 0) {
    lines.push(`No bundle size changes across ${rows.length} entries.`, '');
    return lines.join('\n');
  }
  lines.push('| Path | Size | Change |', '| - | -: | -: |');
  for (const row of shown) {
    const size = row.head === undefined ? '—' : formatBytes(row.head);
    const over = row.passed ? '' : ' ⛔ over limit';
    lines.push(`| ${cell(row.name)} | ${size} | ${formatChange(row)}${over} |`);
  }
  if (unchanged > 0) {
    lines.push(
      '',
      `${unchanged} unchanged ${unchanged === 1 ? 'entry' : 'entries'} omitted.`
    );
  }
  lines.push('');
  return lines.join('\n');
}

export async function run(args) {
  const [basePath, headPath, outPath] = args;
  if (!basePath || !headPath || !outPath) {
    throw new Error(
      'Usage: size-report.mjs <base.json> <head.json> <report.md>'
    );
  }
  const base = parseSizeLimitOutput(await readFile(basePath, 'utf8'), 'base');
  const head = parseSizeLimitOutput(await readFile(headPath, 'utf8'), 'head');
  const rows = compareSizes(base, head);
  await writeFile(outPath, renderSizeReport(rows));
  return rows.every((row) => row.passed);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  run(process.argv.slice(2)).then(
    (passed) => {
      if (!passed) {
        console.error('At least one bundle is over its size limit.');
        process.exitCode = 1;
      }
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    }
  );
}
