import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
// oxlint-disable-next-line no-restricted-imports -- only the build config and its loader read the manifest
import * as v from 'valibot';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';

const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const hash = v.pipe(v.string(), v.regex(/^[a-f0-9]{16}$/));
const offset = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const siteSchema = v.object({
  id: hash,
  start: offset,
  end: offset,
  kind: v.picklist(['direct', 'deferred']),
  hashes: v.pipe(v.array(hash), v.nonEmpty()),
  resolution: v.picklist(['exact', 'finite']),
  jsxChild: v.optional(v.literal(true)),
});
const manifestSchema = v.object({
  format: v.literal('gt-extract-manifest'),
  version: v.literal(1),
  incomplete: v.literal(false),
  files: v.pipe(
    v.array(
      v.object({
        path: v.string(),
        digest: v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
        diagnostics: v.pipe(v.array(v.unknown()), v.empty()),
        sites: v.array(siteSchema),
      })
    ),
    v.nonEmpty()
  ),
});

export type Site = v.InferOutput<typeof siteSchema> & { token: string };
export type SourceFile = { path: string; digest: string; sites: Site[] };

export function fail(whatHappened: string, details: string): never {
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened,
      details,
      fix: 'Regenerate a complete extraction manifest from the original sources and run a clean build',
    })
  );
}

export function digest(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

export function projectPath(root: string, file: string) {
  return relative(root, file).split(sep).join('/');
}

function checkPath(root: string, path: string) {
  if (
    !path ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.includes(':') ||
    path === '..' ||
    path.startsWith('../') ||
    projectPath(root, resolve(root, path)) !== path
  )
    fail('Expected a project-relative source path', path);
}

export function readText(file: string) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    fail('Could not read a translation evidence input', file);
  }
}

export function readManifest(root: string, manifestPath: string) {
  const text = readText(manifestPath);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    fail('Invalid extraction manifest JSON', manifestPath);
  }
  const result = v.safeParse(manifestSchema, data, { abortEarly: true });
  if (!result.success)
    fail(
      'Expected a complete v1 extraction manifest',
      manifestPath + ' (' + v.getDotPath(result.issues[0]) + ')'
    );

  const files = new Map<string, SourceFile>();
  const markers = new Map<string, Site>();
  const ids = new Set<string>();
  for (const { path, digest: sourceDigest, sites } of result.output.files) {
    checkPath(root, path);
    if (!sourcePattern.test(path) || path.split('/').includes('node_modules'))
      fail('Unsupported translation source path', path);
    if (files.has(path)) fail('Duplicate extraction path', path);
    const entries: Site[] = [];
    for (const site of sites) {
      const { id, start, end, hashes, kind, resolution } = site;
      if (
        start >= end ||
        ids.has(id) ||
        id !== digest(JSON.stringify([path, start, end])).slice(0, 16)
      )
        fail('Invalid or duplicate translation site', path);
      ids.add(id);
      // Only compare a hash to its predecessor when the index is positive.
      if (
        (resolution === 'exact') !== (hashes.length === 1) ||
        hashes.some((value, i) => i > 0 && value <= hashes[i - 1]!)
      )
        fail(
          'Expected sorted, distinct translation hashes matching the resolution',
          path
        );
      const token =
        'GTE1_' +
        digest(
          JSON.stringify([
            path,
            sourceDigest,
            start,
            end,
            kind,
            hashes,
            site.jsxChild,
          ])
        ).slice(0, 16);
      if (markers.has(token))
        fail('Translation evidence token collision', path);
      const entry = { ...site, token };
      markers.set(token, entry);
      entries.push(entry);
    }
    files.set(path, { path, digest: sourceDigest, sites: entries });
  }
  return { files, markers, fingerprint: digest(text) };
}

export function checkSource(
  source: string,
  file: SourceFile,
  allowStrippedBom: boolean
) {
  if (source.includes('GTE1_'))
    fail('Reserved translation evidence prefix in source', file.path);
  if (digest(source) === file.digest) return 0;
  // The loader runner may remove one leading BOM, which counts as one UTF-16 code unit in the manifest.
  if (allowStrippedBom && digest('\uFEFF' + source) === file.digest) return 1;
  fail('Stale translation source digest', file.path);
}

function checkRealPath(path: string) {
  let resolved;
  try {
    resolved = realpathSync(path);
  } catch {
    fail('Missing translation source', path);
  }
  if (resolved !== path)
    fail('Unsupported symbolic link in translation sources', path);
}

export function readSource(root: string, file: SourceFile) {
  const path = join(root, file.path);
  checkRealPath(path);
  const source = readText(path);
  checkSource(source, file, false);
  return source;
}

export function checkCoverage(
  root: string,
  sourceDirs: string[],
  files: Map<string, SourceFile>
) {
  function visit(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const path = dir + '/' + entry.name;
      if (entry.isSymbolicLink())
        fail('Unsupported symbolic link in translation sources', path);
      if (entry.isDirectory()) visit(path);
      else if (
        sourcePattern.test(path) &&
        !/\.d\.[cm]?ts$/.test(path) &&
        !files.has(path)
      )
        fail('Missing extraction manifest entry', path);
    }
  }
  for (const dir of sourceDirs) {
    checkPath(root, dir);
    checkRealPath(join(root, dir));
    visit(dir);
  }
}
