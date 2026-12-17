import fs from 'node:fs';
import path from 'node:path';
import type { Updates } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { toLockPath as projectRelativePath } from '../extraction/cache/cacheInputs.js';
import { logErrorAndExit } from '../console/logging.js';

export function sourceCatalogError(
  whatHappened: string,
  details?: string[]
): never {
  return logErrorAndExit(
    createDiagnosticMessage({
      source: 'gt',
      severity: 'Error',
      whatHappened,
      reassurance: 'Nothing was written',
      details,
    })
  );
}

function fileIdentity(file: string): string {
  if (fs.existsSync(file)) return fs.realpathSync(file);
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
    return path.resolve(path.dirname(file), fs.readlinkSync(file));
  }
  const dir = path.dirname(file);
  return dir === file
    ? path.resolve(file)
    : path.join(fileIdentity(dir), path.basename(file));
}

export function checkSourceOutputs(
  outputs: Set<string | undefined>,
  protectedFiles: (string | undefined)[]
): void {
  const inputs = new Set<string>();
  for (const file of protectedFiles) if (file) inputs.add(fileIdentity(file));
  for (const file of outputs) {
    if (!file) continue;
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (
      inputs.has(fileIdentity(file)) ||
      (stat && (!stat.isFile() || stat.nlink > 1))
    ) {
      sourceCatalogError(
        'Choose a separate files.gt.output path for the source catalog and its metadata',
        [file]
      );
    }
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function occurrence({
  dataFormat,
  metadata: { id, context, maxChars, filePaths },
}: Updates[number]) {
  return {
    dataFormat,
    id,
    context,
    maxChars,
    filePaths: filePaths?.map(projectRelativePath).sort(compare),
  };
}

export function sourceMetadata(updates: Updates): Record<string, unknown> {
  const groups = new Map<string, ReturnType<typeof occurrence>[]>();
  for (const update of updates) {
    const { hash } = update.metadata;
    if (!hash) continue;
    const group = groups.get(hash);
    if (group) group.push(occurrence(update));
    else groups.set(hash, [occurrence(update)]);
  }

  return Object.fromEntries(
    Array.from(groups, ([hash, entries]) => {
      // Sort whole occurrences so each ID stays with its own paths across scan orders.
      entries.sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
      return [hash, entries.length === 1 ? entries[0] : entries];
    })
  );
}
