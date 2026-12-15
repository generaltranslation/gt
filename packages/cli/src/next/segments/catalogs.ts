import fs from 'node:fs';
import path from 'node:path';
import type { Updates } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { hashSource } from 'generaltranslation/id';
import { GT_PARSING_FLAGS_DEFAULT } from '../../config/defaults.js';
import { DEFAULT_SRC_PATTERNS } from '../../config/generateSettings.js';
import { matchFiles } from '../../fs/matchFiles.js';
import type { GTConfigFile } from '../../fs/config/loadConfig.js';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { Libraries } from '../../types/libraries.js';
import { matchesDerivedText, messagePattern } from './dependencies.js';
import { traceModules } from './trace.js';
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

function add<K, V>(index: Map<K, V[]>, key: K, value: V) {
  const values = index.get(key);
  if (values) values.push(value);
  else index.set(key, [value]);
}

function indexFiles(
  updates: Updates,
  graph: Awaited<ReturnType<typeof traceModules>>
) {
  const byFile = new Map<string, string[]>();
  const exact = new Map<string, string[]>();
  const trees = new Map<string, string[]>();
  const patterns = new Map<string, string[]>();
  const derived = new Map<number, { pieces: string[][]; file: string }[]>();
  const labels = new Map<string, string[]>();
  for (const [file, refs] of graph) {
    for (const hash of refs.hashes) add(exact, hash, file);
    for (const tree of refs.unresolved) add(trees, tree, file);
    // An external tag such as styled.div can have the same empty pieces as a translation.
    for (const { local, pieces } of refs.patterns) {
      if (!local) continue;
      if (pieces.some((part) => part.length > 1)) {
        add(derived, pieces.length, { pieces, file });
      } else {
        add(patterns, JSON.stringify(pieces.flat()), file);
      }
    }
    for (const label of refs.labels) add(labels, label, file);
  }

  // Indirect uses can retain an existing key, but must never invent one.
  for (const {
    dataFormat,
    source,
    metadata: { hash, filePaths },
  } of updates) {
    if (!hash) continue;
    for (const file of filePaths ?? [])
      add(byFile, fs.realpathSync(file), hash);
    for (const file of exact.get(hash) ?? []) add(byFile, file, hash);
    if (dataFormat === 'MESSAGE_TREE') {
      if (trees.size) {
        const tree = hashSource({ source, dataFormat });
        for (const file of trees.get(tree) ?? []) add(byFile, file, hash);
      }
      if (patterns.size || derived.size) {
        const text = messagePattern(source);
        if (patterns.size)
          for (const file of patterns.get(JSON.stringify(text)) ?? [])
            add(byFile, file, hash);
        for (const { pieces, file } of derived.get(text.length) ?? []) {
          if (text.every((value, i) => matchesDerivedText(pieces[i]!, value)))
            add(byFile, file, hash);
        }
      }
    } else if (dataFormat === 'JSX' && typeof source === 'string') {
      for (const file of labels.get(source) ?? []) add(byFile, file, hash);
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
  const files = matchFiles(app, [`**/${entries}.{tsx,ts,jsx,js}`])
    .map((file) => path.normalize(file))
    .sort();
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
  const allScopes = [root, ...scopes.values()];
  const graph = await traceModules(
    allScopes.map((scope) => scope.modules),
    options.conditionNames,
    track
  );
  // A client import outside the CLI globs can still use a key that another page would claim.
  const sources = new Set(
    matchFiles(process.cwd(), config.src ?? DEFAULT_SRC_PATTERNS).map((file) =>
      path.normalize(file)
    )
  );
  for (const file of graph.keys()) sources.add(file);
  const skipped: string[] = [];
  const { updates, errors } = await createInlineUpdates(
    Libraries.GT_NEXT,
    true,
    { files: [...sources], msgHashes: root.hashes },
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
  // A msg declaration can be rendered under any segment, including a sibling.
  for (const { msgHashes } of graph.values()) {
    for (const hash of msgHashes) root.hashes.add(hash);
  }
  const byFile = indexFiles(updates, graph);
  for (const file of byFile.keys()) if (!graph.has(file)) track(file);
  for (const { hashes, modules } of allScopes) {
    for (const file of modules) {
      for (const hash of byFile.get(file) ?? []) hashes.add(hash);
    }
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
