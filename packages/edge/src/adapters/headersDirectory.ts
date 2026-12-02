import { cp, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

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

/** Whether `directory` holds only what an earlier move wrote: a manifest and its locales' headers. */
async function holdsOnlyHeaders(
  directory: string,
  entries: readonly string[]
): Promise<boolean> {
  let manifest: { version?: unknown; locales?: unknown };
  try {
    manifest = JSON.parse(
      await readFile(path.join(directory, 'manifest.json'), 'utf8')
    ) as typeof manifest;
  } catch {
    return false;
  }
  if (manifest.version !== 1 || !Array.isArray(manifest.locales)) return false;
  const known = new Set<unknown>(['manifest.json', ...manifest.locales]);
  return entries.every((entry) => known.has(entry));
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
    !(await holdsOnlyHeaders(to, existing))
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
