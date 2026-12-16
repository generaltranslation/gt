import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GT_LIBRARIES } from '../../types/libraries.js';
import type { Diagnostic } from './types.js';

function readPackage(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function createPackageAliases(
  resolve: (file: string, source: string) => string | null
) {
  const packages = new Map<string, Map<string, string>>();
  function aliases(dir: string): Map<string, string> {
    const previous = packages.get(dir);
    if (previous) return previous;
    const file = join(dir, 'package.json');
    const parent = dirname(dir);
    // A nested package.json can set only the module type and inherit dependencies from a workspace.
    const result = new Map<string, string>(
      dir === parent ? undefined : aliases(parent)
    );
    if (existsSync(file)) {
      const pkg = readPackage(file);
      for (const key of [
        'devDependencies',
        'peerDependencies',
        'dependencies',
        'optionalDependencies',
      ]) {
        const deps = pkg[key];
        if (!deps || typeof deps !== 'object') continue;
        for (const [name, version] of Object.entries(deps)) {
          if (typeof version !== 'string') continue;
          const library = GT_LIBRARIES.find(
            (lib) =>
              version === 'npm:' + lib || version.startsWith('npm:' + lib + '@')
          );
          if (library) result.set(name, library);
          else result.delete(name);
        }
      }
    }
    packages.set(dir, result);
    return result;
  }

  return (file: string, source: string, diagnostics?: Diagnostic[]) => {
    if (source.startsWith('.') || source.startsWith('/')) return source;
    const name = source.split('/', source.startsWith('@') ? 2 : 1).join('/');
    const library = aliases(dirname(file)).get(name);
    if (!library) return source;
    const target = resolve(file, source);
    // A tsconfig path or a stale install can shadow the declared npm alias.
    for (const base of createRequire(file).resolve.paths(name) ?? []) {
      const dir = join(base, name);
      if (!existsSync(join(dir, 'package.json'))) continue;
      if (
        target &&
        realpathSync(target).startsWith(realpathSync(dir) + sep) &&
        readPackage(join(dir, 'package.json')).name === library
      ) {
        return library + source.slice(name.length);
      }
      break;
    }
    diagnostics?.push({
      code: 'unresolved-package-alias',
      message: createDiagnosticMessage({
        whatHappened: 'Could not verify the installed GT package alias',
        details: source,
      }),
    });
    return source;
  };
}
