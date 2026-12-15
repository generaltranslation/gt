import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import type { Updates } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GT_PARSING_FLAGS_DEFAULT } from '../../config/defaults.js';
import { matchFiles } from '../../fs/matchFiles.js';
import type { GTConfigFile } from '../../fs/config/loadConfig.js';
import {
  resolveImportTarget,
  type ResolutionMemo,
} from '../../react/jsx/utils/resolveImportPath.js';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { Libraries } from '../../types/libraries.js';
import { dependencies, indexTemplates } from './dependencies.js';
import { parseModule, routeId, routeScope } from './route.js';

const entries =
  '{layout,page,template,default,error,global-error,loading,not-found,global-not-found,forbidden,unauthorized}';
const defaultConditions = ['browser', 'import', 'default'];

type Scope = { modules: Set<string>; hashes: Set<string> };

function scope(): Scope {
  return { modules: new Set(), hashes: new Set() };
}

function findScopes(app: string, files: string[]) {
  const scopes = new Map<string, Scope>();
  const layouts = new Map<string, Scope>();
  for (const file of files) {
    if (!/^(page|layout)\.[jt]sx?$/.test(path.basename(file))) continue;
    const source = fs.readFileSync(file, 'utf8');
    if (
      !source.includes('experimentalScope') ||
      !routeScope(parseModule(file, source))
    )
      continue;
    const own = scope();
    if (path.basename(file).startsWith('layout.')) {
      if (path.dirname(file) === app) continue;
      layouts.set(path.dirname(file), own);
    }
    scopes.set(file, own);
  }
  const root = scope();
  const parents = new Map<string, Scope[]>();
  for (const file of files) {
    const own = scopes.get(file);
    const ancestors: Scope[] = [];
    for (
      let dir = path.dirname(file);
      dir.startsWith(app + path.sep);
      dir = path.dirname(dir)
    ) {
      const layout = layouts.get(dir);
      if (layout && layout !== own) ancestors.push(layout);
    }
    (own ?? ancestors[0] ?? root).modules.add(file);
    if (own) parents.set(file, [...ancestors, root]);
  }
  return { root, scopes, parents };
}

function indexFiles(updates: Updates) {
  const byFile = new Map<string, string[]>();
  for (const {
    metadata: { hash, filePaths },
  } of updates) {
    if (!hash) continue;
    for (const name of filePaths ?? []) {
      const file = fs.realpathSync(name);
      const keys = byFile.get(file) ?? [];
      keys.push(hash);
      byFile.set(file, keys);
    }
  }
  return byFile;
}

export async function extractCatalogs(
  config: Partial<GTConfigFile>,
  track: (file: string) => void,
  trackDir: (dir: string) => void
) {
  const app = path.resolve(fs.existsSync('app') ? 'app' : 'src/app');
  // A new page can start using a key that previously belonged to a sibling.
  trackDir(app);
  const files = matchFiles(app, [`**/${entries}.{tsx,ts,jsx,js}`]).sort();
  const { root, scopes, parents } = findScopes(app, files);
  if (!scopes.size) return {};

  const flags = {
    ...GT_PARSING_FLAGS_DEFAULT,
    ...config.files?.gt?.parsingFlags,
  };
  if (flags.enableAutoJsxInjection) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'GTSegment extraction cannot rewrite source files',
        fix: 'Disable files.gt.parsingFlags.enableAutoJsxInjection',
      })
    );
  }
  const options = {
    conditionNames: config.parsingOptions?.conditionNames ?? defaultConditions,
  };
  const skipped: string[] = [];
  const { updates, errors } = await createInlineUpdates(
    Libraries.GT_NEXT,
    false,
    config.src,
    flags,
    options,
    skipped
  );
  if (errors.length || skipped.length) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: 'GTSegment extraction was incomplete',
        details: [...errors, ...skipped],
      })
    );
  }

  const byFile = indexFiles(updates);
  for (const file of byFile.keys()) track(file);
  const templates = indexTemplates(updates);
  const configs: ResolutionMemo['configs'] = new Map();
  // A workspace package can export different components to the browser, SSR and RSC.
  const resolvers = [
    options.conditionNames,
    ['node', 'import', 'default'],
    ['react-server', 'node', 'import', 'default'],
  ].map((conditionNames) => {
    const memo: ResolutionMemo = { configs };
    const resolved = new Map<string, string | null>();
    return (file: string, specifier: string) =>
      resolveImportTarget(file, specifier, { conditionNames }, resolved, memo);
  });
  const edges = new Map<string, string[]>();

  function imports(file: string) {
    const known = edges.get(file);
    if (known) return known;
    if (!byFile.has(file)) track(file);
    const ast = parseModule(file, fs.readFileSync(file, 'utf8'));
    const deps: string[] = [];
    const keys = byFile.get(file) ?? [];
    byFile.set(file, keys);
    for (const specifier of dependencies(ast, templates, keys, file)) {
      // A workspace install can resolve the SDK to source outside node_modules.
      if (
        isBuiltin(specifier) ||
        /^(?:gt-next|gt-react|next|react|react-dom)(?:\/|$)/.test(specifier) ||
        specifier === 'server-only' ||
        specifier === 'client-only'
      )
        continue;
      const targets = new Set<string>();
      for (const resolve of resolvers) {
        const target = resolve(file, specifier);
        if (target) targets.add(target);
        if (specifier.startsWith('.')) break;
      }
      if (!targets.size)
        throw new Error(
          createDiagnosticMessage({
            source: 'gt',
            severity: 'Error',
            whatHappened: `Cannot trace import "${specifier}" in ${routeId(file)}`,
            fix: 'Use a relative import or a tsconfig path mapping',
          })
        );
      for (const target of targets) {
        if (!/\.[cm]?[jt]sx?$/.test(target)) continue;
        const dep = fs.realpathSync(target);
        if (!dep.includes(path.sep + 'node_modules' + path.sep)) deps.push(dep);
      }
    }
    edges.set(file, deps);
    return deps;
  }

  // Set iteration visits newly discovered imports once per scope, even through cycles.
  for (const { hashes, modules } of [root, ...scopes.values()]) {
    for (const file of modules) {
      for (const dep of imports(file)) modules.add(dep);
      for (const hash of byFile.get(file) ?? []) hashes.add(hash);
    }
  }

  for (const tsconfig of new Set(configs.values())) {
    if (tsconfig.resultType === 'success')
      track(tsconfig.configFileAbsolutePath);
  }

  const catalogs: Record<string, string[]> = {};
  for (const [file, { hashes }] of scopes) {
    const inherited = parents.get(file)!; // Every entry with its own scope has the root as an ancestor.
    catalogs[routeId(file)] = [...hashes]
      .filter((hash) => !inherited.some((parent) => parent.hashes.has(hash)))
      .sort();
  }
  return catalogs;
}
