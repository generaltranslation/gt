import fs from 'fs';
import path from 'node:path';
import type { NextConfig } from 'next';
import { nodeRequire } from './nodeCompat';

// Turbopack names files relative to its workspace root, which Next can infer above the app.
function workspaceRoot(config: NextConfig) {
  const root =
    config.outputFileTracingRoot ||
    config.turbopack?.root ||
    process.env.NEXT_PRIVATE_OUTPUT_TRACE_ROOT;
  if (root) return root;
  try {
    const findRoot = nodeRequire(
      nodeRequire.resolve('next/dist/lib/find-root', { paths: [process.cwd()] })
    ) as {
      findRootDirAndLockFiles?: (dir: string) => { rootDir: string };
      findRootDir?: (dir: string) => string | undefined;
    };
    return (
      findRoot.findRootDirAndLockFiles?.(process.cwd()).rootDir ??
      findRoot.findRootDir?.(process.cwd())
    );
  } catch {
    return undefined;
  }
}

export function segmentPaths(config: NextConfig) {
  const appDir = ['app', 'src/app'].find((dir) => fs.existsSync(dir));
  if (!appDir) return undefined;
  const projectDir = process.cwd();
  const root = process.env.TURBOPACK ? workspaceRoot(config) : projectDir;
  if (!root) return undefined;
  const prefix = path.relative(root, projectDir).replaceAll('\\', '/');
  if (path.isAbsolute(prefix) || prefix.split('/').includes('..'))
    return undefined;
  return {
    appDir,
    projectDir: projectDir.replaceAll('\\', '/'),
    projectPrefix: prefix,
    pageExtensions: config.pageExtensions,
  };
}
