import { cp, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { stripSlashes } from '../core/slashes.js';
import type { GTSpliceManifest, GTSpliceManifestInput } from '../core/types.js';
import { defineManifest } from '../manifest/manifest.js';

export type MoveHeadersDirectoryOptions = {
  /** The `headersPrefix` directory in the client build. */
  source: string;
  /** Where it is moved, outside every directory a host serves or a build writes. */
  target: string;
  /** The client build directory, which hosts serve. */
  clientDir: string;
  /** The project root. */
  projectRoot: string;
  /** The server build directory, when the framework has one. */
  serverDir?: string;
  /** The diagnostic source, such as `gt-edge (astro)`. */
  diagnosticSource: string;
};

function isInsideOrEqual(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}

async function readEntries(directory: string): Promise<string[] | null> {
  try {
    return await readdir(directory);
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return null;
    throw error;
  }
}

/** The files under `headersPrefix` that `manifest` names, relative to it. */
function filesNamedBy(manifest: GTSpliceManifest): Set<string> {
  const prefix = `/${stripSlashes(manifest.headersPrefix)}/`;
  const files = new Set<string>(['manifest.json']);
  const add = (assetPath: string) => {
    if (assetPath.startsWith(prefix)) files.add(assetPath.slice(prefix.length));
  };
  for (const chunk of Object.values(manifest.chunks)) {
    for (const entry of Object.values(chunk.locales)) add(entry.headerFile);
  }
  for (const document of Object.values(manifest.documents)) add(document);
  return files;
}

/** Whether every file under `directory` is one `owned` names, relative to `root`. */
async function holdsOnly(
  root: string,
  directory: string,
  owned: ReadonlySet<string>
): Promise<boolean> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!(await holdsOnly(root, file, owned))) return false;
      continue;
    }
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (!entry.isFile() || !owned.has(relative)) return false;
  }
  return true;
}

/** Whether `directory` holds only what an earlier move wrote: its manifest and the files it names. */
async function holdsOnlyHeaders(directory: string): Promise<boolean> {
  let manifest: GTSpliceManifest;
  try {
    manifest = defineManifest(
      JSON.parse(
        await readFile(path.join(directory, 'manifest.json'), 'utf8')
      ) as GTSpliceManifestInput
    );
  } catch {
    return false;
  }
  return holdsOnly(directory, directory, filesNamedBy(manifest));
}

/**
 * Moves `headersPrefix` out of the client build, refusing before anything is
 * changed when the target is the client build, holds it or the project, is
 * the server build or holds it, or holds files an earlier move did not write.
 */
export async function moveHeadersDirectory({
  source,
  target,
  clientDir,
  projectRoot,
  serverDir,
  diagnosticSource,
}: MoveHeadersDirectoryOptions): Promise<void> {
  const to = path.resolve(target);
  const refuse = (why: string): never => {
    throw new Error(
      `${diagnosticSource}: refused to move the headers directory to \`${to}\`, because ${why}. Choose an empty directory outside the client build, such as one inside the server build.`
    );
  };
  const client = path.resolve(clientDir);
  if (isInsideOrEqual(client, to)) {
    refuse(
      `it is inside the client build directory \`${client}\`, which hosts serve before the server runs`
    );
  }
  if (
    isInsideOrEqual(to, client) ||
    isInsideOrEqual(to, path.resolve(source))
  ) {
    refuse('it holds the client build');
  }
  if (isInsideOrEqual(to, path.resolve(projectRoot))) {
    refuse('it holds the project');
  }
  if (serverDir !== undefined && isInsideOrEqual(to, path.resolve(serverDir))) {
    refuse(`it holds the server build \`${path.resolve(serverDir)}\``);
  }
  const existing = await readEntries(to);
  if (
    existing !== null &&
    existing.length > 0 &&
    !(await holdsOnlyHeaders(to))
  ) {
    refuse('it holds files gt-edge did not write');
  }

  await rm(to, { recursive: true, force: true });
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(source, to);
  } catch (error) {
    if ((error as { code?: string }).code !== 'EXDEV') throw error;
    await cp(source, to, { recursive: true });
    await rm(source, { recursive: true, force: true });
  }
}
