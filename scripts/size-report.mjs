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
    const reason =
      typeof entries?.error === 'string' ? `: ${entries.error}` : '.';
    throw new Error(
      `The ${label} size-limit output is not a list of entries${reason}`
    );
  }
  const invalid = entries.find(
    (entry) => typeof entry?.name !== 'string' || !Number.isFinite(entry?.size)
  );
  if (invalid !== undefined) {
    throw new Error(
      `The ${label} size-limit output has an entry without a name and size: ${JSON.stringify(invalid)}`
    );
  }
  return entries;
}

// size-limit reports a path that matches no file as a negative size without its limit; a tiny file that exists can also measure negative but keeps its limit.
const unmatched = (entry) => entry.size < 0 && entry.sizeLimit === undefined;

const measured = (entry) =>
  entry !== undefined && !unmatched(entry) ? entry.size : undefined;

function problem(entry) {
  if (unmatched(entry)) return 'no file matched';
  if (entry.passed !== false) return undefined;
  return typeof entry.sizeLimit === 'number'
    ? `over ${formatBytes(entry.sizeLimit)} limit`
    : 'over limit';
}

export function compareSizes(base, head) {
  const baseByName = new Map(base.map((entry) => [entry.name, entry]));
  const headNames = new Set(head.map((entry) => entry.name));
  const rows = head.map((entry) => ({
    name: entry.name,
    base: measured(baseByName.get(entry.name)),
    head: measured(entry),
    problem: problem(entry),
  }));
  for (const entry of base) {
    if (!headNames.has(entry.name)) {
      rows.push({ name: entry.name, base: measured(entry), head: undefined });
    }
  }
  return rows;
}

export function formatBytes(bytes) {
  if (Math.abs(bytes) < 1000) return `${bytes} B`;
  return `${Number((bytes / 1000).toFixed(2))} kB`;
}

function formatPercent(diff, base) {
  const percent = Math.abs((diff / base) * 100);
  return percent < 0.01 ? '<0.01%' : `${percent.toFixed(2)}%`;
}

function formatChange({ base, head, problem }) {
  if (head === undefined) return problem ? '—' : 'removed';
  if (base === head) return 'no change';
  if (base === undefined) return 'new';
  const diff = head - base;
  const sign = diff > 0 ? '+' : '−';
  const percent = base === 0 ? '' : ` (${sign}${formatPercent(diff, base)})`;
  return `${sign}${formatBytes(Math.abs(diff))}${percent} ${diff > 0 ? '🔺' : '🔽'}`;
}

function cell(text) {
  return String(text).replaceAll('|', '\\|');
}

export function renderSizeReport(rows) {
  const shown = rows.filter((row) => row.base !== row.head || row.problem);
  const unchanged = rows.length - shown.length;
  const lines = [SIZE_REPORT_HEADING, ''];
  if (shown.length === 0) {
    lines.push(
      `No bundle size changes across ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}.`,
      ''
    );
    return lines.join('\n');
  }
  lines.push('| Path | Size | Change |', '| - | -: | -: |');
  for (const row of shown) {
    const size = row.head === undefined ? '—' : formatBytes(row.head);
    const note = row.problem ? ` ⛔ ${row.problem}` : '';
    lines.push(`| ${cell(row.name)} | ${size} | ${formatChange(row)}${note} |`);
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
  return rows.every((row) => !row.problem);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  run(process.argv.slice(2)).then(
    (passed) => {
      if (!passed) {
        console.error(
          'At least one bundle is over its size limit or matched no file.'
        );
        process.exitCode = 1;
      }
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    }
  );
}
