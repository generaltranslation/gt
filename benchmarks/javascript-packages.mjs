import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Each benchmark can compare commits from either side of the package move.
export function javascriptPackagesPath(root) {
  return existsSync(join(root, 'packages/javascript/core/package.json'))
    ? 'packages/javascript'
    : 'packages';
}
