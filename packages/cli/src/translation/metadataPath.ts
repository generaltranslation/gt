import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { logErrorAndExit } from '../console/logging.js';
import { createFileMapping } from '../formats/files/fileMapping.js';
import type { Settings } from '../types/index.js';
import { GT_LOCK_FILE } from '../fs/config/downloadedVersions.js';
import {
  companionMetadataPath,
  keyedMetadataPaths,
} from '../formats/parseKeyedMetadata.js';

const MAX_SYMLINK_DEPTH = 40;

const SERVED_DIRECTORIES = new Set(['public', 'static']);

const publicSourceCodeError = (metadataPath: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened:
      '--metadata without a path would put source code snippets in a publicly served directory',
    why: 'includeSourceCodeContext is on and the source file is under public/ or static/',
    fix: 'Pass a --metadata path outside the served directory',
    details: metadataPath,
  });

const metadataPathCollisionError = (metadataPath: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened: 'The --metadata path conflicts with a locale file',
    why: 'each output needs a separate file',
    fix: 'Pass a --metadata path separate from all configured source and target files',
    details: metadataPath,
  });

const metadataLockfileError = createDiagnosticMessage({
  source: 'gt',
  severity: 'Error',
  whatHappened: `The --metadata path conflicts with the project lockfile ${GT_LOCK_FILE}`,
  fix: 'Choose a separate file for entry metadata',
});

export function mappedTranslationPaths(settings: Settings): string[] {
  const { resolvedPaths, placeholderPaths, transformPaths, transformFormats } =
    settings.files;
  const mapping = createFileMapping(
    resolvedPaths,
    { ...placeholderPaths, gt: undefined },
    transformPaths,
    transformFormats,
    settings.locales,
    settings.defaultLocale
  );
  return Object.values(mapping).flatMap((files) => Object.values(files));
}

export function checkSourceOnlyPath(
  sourceFile: string,
  targetFiles: string[]
): void {
  const collides = conflictsWith(physicalPath(sourceFile));
  const target = targetFiles.find(
    (file) => file !== sourceFile && collides(file)
  );
  if (target) {
    logErrorAndExit(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened:
          '--source-only cannot write the source catalog without changing a target locale file',
        fix: 'Use separate files for the source and target catalogs',
        details: [sourceFile, target],
      })
    );
  }
}

export function resolveMetadataPath(
  metadata: string | true,
  sourceFile: string,
  targetFiles: string[],
  settings: Settings
): string {
  const metadataPath =
    metadata === true ? companionMetadataPath(sourceFile) : metadata;
  if (
    metadata === true &&
    settings.files.gtJson?.parsingFlags?.includeSourceCodeContext &&
    isInServedDirectory(metadataPath)
  ) {
    logErrorAndExit(publicSourceCodeError(path.resolve(metadataPath)));
  }
  const resolved = physicalPath(metadataPath);
  const collides = conflictsWith(resolved);
  const { resolvedPaths } = settings.files;
  const keyedSources = [
    ...(resolvedPaths.json ?? []),
    ...(resolvedPaths.yaml ?? []),
  ];
  if (
    [sourceFile, ...targetFiles].some(collides) ||
    Object.values(resolvedPaths).flat().some(collides) ||
    keyedSources.some((file) => keyedMetadataPaths(file).some(collides))
  ) {
    logErrorAndExit(metadataPathCollisionError(resolved));
  }
  if (collides(GT_LOCK_FILE)) logErrorAndExit(metadataLockfileError);
  return resolved;
}

export function checkMetadataInputs(
  resolved: string,
  inputs: (string | undefined)[]
): void {
  const collides = conflictsWith(resolved);
  const input = inputs.find((file) => file && collides(file));
  if (input) {
    logErrorAndExit(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'The --metadata path conflicts with a project input',
        fix: 'Choose a separate file for entry metadata',
        details: [input, resolved],
      })
    );
  }
}

function conflictsWith(resolved: string) {
  const identity = fileIdentity(resolved);
  return (file: string) => {
    const other = physicalPath(file);
    if (overlap(other, resolved)) return true;
    if (identity !== undefined && fileIdentity(other) === identity) return true;
    return (
      overlap(other.toLowerCase(), resolved.toLowerCase()) &&
      ignoresCase(path.dirname(resolved))
    );
  };
}

function overlap(a: string, b: string): boolean {
  return a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
}

function isInServedDirectory(filePath: string): boolean {
  const target = physicalPath(filePath);
  const asWritten = path.relative(process.cwd(), path.resolve(filePath));
  const resolved = path.relative(physicalPath(process.cwd()), target);
  const namesServedDirectory = [asWritten, resolved].some((relative) =>
    relative
      .split(path.sep)
      .some((segment) => SERVED_DIRECTORIES.has(segment.toLowerCase()))
  );
  const insideServedDirectory = [...SERVED_DIRECTORIES].some((name) => {
    const relative = path.relative(physicalPath(name), target);
    return (
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    );
  });
  return namesServedDirectory || insideServedDirectory;
}

// A missing file has no inode to compare, and --check and --dry-run must not create probe files.
function ignoresCase(directory: string): boolean {
  const parent = path.dirname(directory);
  if (parent === directory) return false;
  const name = path.basename(directory);
  const alternate =
    name.toLowerCase() === name ? name.toUpperCase() : name.toLowerCase();
  const identity = fileIdentity(directory);
  if (identity === undefined || alternate === name) return ignoresCase(parent);
  return fileIdentity(path.join(parent, alternate)) === identity;
}

/** Resolves a possibly missing path through its nearest existing ancestor, following dangling symlinks, with `realpathSync.native` because the JS version collapses `..` before following symlinks. */
function physicalPath(filePath: string, depth = 0): string {
  const missing: string[] = [];
  let current = path.isAbsolute(filePath)
    ? filePath
    : `${process.cwd()}${path.sep}${filePath}`;
  for (;;) {
    try {
      const resolved = path.join(fs.realpathSync.native(current), ...missing);
      // Collapsing a missing directory followed by ".." can expose another symlink.
      return missing.includes('..') ? physicalPath(resolved, depth) : resolved;
    } catch {
      const target = danglingLinkTarget(current);
      if (target !== undefined && depth < MAX_SYMLINK_DEPTH) {
        const linked = path.isAbsolute(target)
          ? target
          : `${path.dirname(current)}${path.sep}${target}`;
        return physicalPath([linked, ...missing].join(path.sep), depth + 1);
      }
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(filePath);
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
}

function danglingLinkTarget(filePath: string): string | undefined {
  try {
    return fs.readlinkSync(filePath);
  } catch {
    return undefined;
  }
}

function fileIdentity(filePath: string): string | undefined {
  try {
    const { dev, ino } = fs.statSync(filePath, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return undefined;
  }
}
