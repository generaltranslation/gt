import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  resolveImportTarget,
  type ResolutionMemo,
} from '../../react/jsx/utils/resolveImportPath.js';
import { resetTypeCheckers } from '../../react/jsx/utils/typeChecker.js';
import {
  GT_LIBRARIES_UPSTREAM,
  isGTImportSource,
  Libraries,
} from '../../types/libraries.js';
import {
  componentReferences,
  isComponentSource,
  type ForwardedComponent,
} from './components.js';
import { exportName, selectMember, type ImportedValue } from './imports.js';
import { collectMessageCalls } from './messageCalls.js';
import {
  moduleExports,
  messageExports,
  type MessageImports,
} from './messageExports.js';
import { dependencies, supplementalHashes } from './dependencies.js';
import { parseModule, routeId } from './route.js';

type Layer = 'server' | 'client';
type Module = Awaited<ReturnType<typeof dependencies>> & { labels: string[] };

export async function traceModules(
  scopes: Set<string>[],
  conditions: string[],
  track: (file: string) => void
) {
  const configs: ResolutionMemo['configs'] = new Map();
  const fileDependencies = new Set<string>();
  const custom = conditions.filter(
    (condition) =>
      ![
        'browser',
        'node',
        'react-server',
        'import',
        'require',
        'development',
      ].includes(condition)
  );
  function resolver(conditionNames: string[]) {
    const memo: ResolutionMemo = { configs, fileDependencies };
    const cache = new Map<string, string | null>();
    return (file: string, specifier: string) =>
      resolveImportTarget(file, specifier, { conditionNames }, cache, memo);
  }
  function resolvers(kind: 'import' | 'require') {
    const common = [kind, 'module', 'production', 'default', ...custom];
    const client = [
      resolver(['browser', ...common]),
      resolver(['node', ...common]),
    ];
    return {
      client,
      server: [...client, resolver(['react-server', 'node', ...common])],
    };
  }
  const targets = {
    imports: resolvers('import'),
    requires: resolvers('require'),
  };
  const graph = new Map<string, Module>();
  const messageSources = new Map<string, Map<string, string>>();
  const messageImports = new Map<string, MessageImports>();
  const pendingMessages = new Set<string>();
  const consumers = new Map<
    string,
    { file: string; source: string; kind: ImportedValue['kind'] }[]
  >();
  const forwarded = new Map<string, Set<string>>();
  const queue: { file: string; imported: string }[] = [];
  function inspect(
    file: string,
    ast: ReturnType<typeof parseModule>,
    refs: Module,
    forward?: ForwardedComponent
  ) {
    const { labels, hashes, exports } = componentReferences(ast, file, forward);
    refs.hashes.push(...hashes);
    refs.labels.push(...labels);
    if (exports.size) {
      const seen = forwarded.get(file) ?? new Set<string>();
      for (const imported of exports) {
        if (seen.has(imported)) continue;
        seen.add(imported);
        queue.push({ file, imported });
      }
      forwarded.set(file, seen);
    }
  }
  const edges = {
    server: new Map<string, string[]>(),
    client: new Map<string, string[]>(),
  };

  function resolve(file: string, info: Module, layer: Layer) {
    const cached = edges[layer].get(file);
    if (cached) return cached;
    const deps = new Set<string>();
    for (const kind of ['imports', 'requires'] as const) {
      for (const [specifier, resolvedFiles] of info[kind]) {
        // A workspace install can resolve the SDK to source outside node_modules.
        if (
          isBuiltin(specifier) ||
          isGTImportSource(
            specifier,
            GT_LIBRARIES_UPSTREAM[Libraries.GT_NEXT]
          ) ||
          /^(?:next|react|react-dom)(?:\/|$)/.test(specifier) ||
          specifier === 'server-only' ||
          specifier === 'client-only'
        )
          continue;
        const resolved = new Set<string>();
        for (const getTarget of targets[kind][layer]) {
          const target = getTarget(file, specifier);
          if (!target || resolved.has(target)) continue;
          resolved.add(target);
          if (/\.[cm]?[jt]sx?$/.test(target)) {
            const dep = fs.realpathSync(target);
            if (!dep.includes(path.sep + 'node_modules' + path.sep)) {
              deps.add(dep);
              if (!resolvedFiles.includes(dep)) resolvedFiles.push(dep);
              const readers = consumers.get(dep) ?? [];
              readers.push({ file, source: specifier, kind });
              consumers.set(dep, readers);
            }
          }
          if (specifier.startsWith('.')) break;
        }
        if (!resolved.size)
          throw new Error(
            createDiagnosticMessage({
              source: 'gt',
              severity: 'Error',
              whatHappened: `Cannot trace import "${specifier}" in ${routeId(file)}`,
              fix: 'Use a relative import or a tsconfig path mapping',
            })
          );
      }
    }
    const list = [...deps];
    edges[layer].set(file, list);
    return list;
  }

  resetTypeCheckers();
  for (const modules of scopes) {
    const clients = new Set<string>();
    // A shared file can be imported in both layers, with different package exports.
    for (const layer of ['server', 'client'] as const) {
      const pending = layer === 'server' ? modules : clients;
      for (const file of pending) {
        let info = graph.get(file);
        if (!info) {
          const ast = parseModule(file, fs.readFileSync(file, 'utf8'));
          const refs = await dependencies(ast, file);
          if (refs.readsMessages) {
            const exposed = messageExports(ast);
            if (exposed.size) {
              messageSources.set(file, exposed);
              pendingMessages.add(file);
            }
          }
          const readsComponents = [
            ...refs.imports.keys(),
            ...refs.requires.keys(),
          ].some(isComponentSource);
          info = { ...refs, labels: [] };
          if (readsComponents) inspect(file, ast, info);
          graph.set(file, info);
          track(file);
        }
        if (layer === 'server' && info.client) {
          clients.add(file);
          continue;
        }
        modules.add(file);
        for (const dep of resolve(file, info, layer)) pending.add(dep);
      }
    }
  }
  // Only re-exports need a second pass because a consumer can precede the module it imports.
  for (const { file: target, imported } of queue) {
    for (const { file, source, kind } of consumers.get(target) ?? []) {
      const ast = parseModule(file, fs.readFileSync(file, 'utf8'));
      const refs = graph.get(file)!; // Every consumer was visited when resolving its dependencies.
      inspect(file, ast, refs, { source, imported, kind });
    }
  }
  function importsFor(file: string): MessageImports {
    const imports = messageImports.get(file) ?? {
      imports: new Map(),
      requires: new Map(),
    };
    messageImports.set(file, imports);
    return imports;
  }

  // A cycle settles when no import gains a new helper name.
  for (const target of pendingMessages) {
    pendingMessages.delete(target);
    const helpers = messageSources.get(target)!; // Only modules exporting helpers enter this set.
    // TypeScript reads exported const bindings back through exports inside the defining file.
    importsFor(target).local = helpers;
    for (const { file, source, kind } of consumers.get(target) ?? []) {
      const imports = importsFor(file);
      const aliases = imports[kind].get(source) ?? new Map<string, string>();
      const count = aliases.size;
      for (const [key, value] of helpers) aliases.set(key, value);
      if (aliases.size === count) continue;
      imports[kind].set(source, aliases);
      const exposed = messageExports(
        parseModule(file, fs.readFileSync(file, 'utf8')),
        imports
      );
      if (exposed.size > (messageSources.get(file)?.size ?? 0)) {
        messageSources.set(file, exposed);
        pendingMessages.add(file);
      }
    }
  }
  await finishMessages(graph, messageImports);
  for (const tsconfig of new Set(configs.values())) {
    if (tsconfig.resultType === 'success')
      track(tsconfig.configFileAbsolutePath);
  }
  for (const file of fileDependencies) {
    if (path.basename(file) !== 'package.json') continue;
    const manifest = fs.realpathSync(file);
    if (!manifest.includes(path.sep + 'node_modules' + path.sep))
      track(manifest);
  }
  return graph;
}

/** Use the targets already selected for each import and require in the route graph. */
async function finishMessages(
  graph: Map<string, Module>,
  messageImports: Map<string, MessageImports>
) {
  const cache = new Map<string, ReturnType<typeof moduleExports>>();
  function exportsOf(file: string) {
    let table = cache.get(file);
    if (!table) {
      table = moduleExports(parseModule(file, fs.readFileSync(file, 'utf8')));
      cache.set(file, table);
    }
    return table;
  }

  for (const [file, refs] of graph) {
    const imports = messageImports.get(file);
    if (refs.hasCompiledTemplates || imports) {
      await supplementalHashes(
        parseModule(file, fs.readFileSync(file, 'utf8')),
        file,
        refs,
        imports,
        (ref) => {
          const targets = refs[ref.kind].get(ref.source);
          return (
            !!targets?.length &&
            targets.every((target) => exportsOf(target).named.get(ref.name)?.fn)
          );
        }
      );
    }
    // A bare import can resolve to a local workspace, including a forwarded tag.
    for (const pattern of refs.patterns) {
      const source = pattern.source;
      if (
        source &&
        (refs.imports.get(source)?.length || refs.requires.get(source)?.length)
      )
        pattern.local = true;
    }
    if (!refs.renderers.length) continue;
    const seen = new Set<string>();
    const { parameter } = collectMessageCalls(
      file,
      refs.hashes,
      refs.renderers
    );
    // Each parameter can pass the renderer to another imported helper.
    for (const request of refs.renderers) {
      const { owner, callee, index, property } = request;
      const local = typeof callee === 'string';
      const member = local ? undefined : callee.member;
      const name = local ? callee : exportName(callee);
      const files = local
        ? [owner]
        : graph.get(owner)?.[callee.kind].get(callee.source);
      for (const target of files ?? []) {
        const key = JSON.stringify([target, name, member, index, property]);
        if (seen.has(key)) continue;
        seen.add(key);
        const table = exportsOf(target);
        const entry = table.named.get(name);
        if (!entry && name !== 'default') {
          for (const star of table.stars)
            refs.renderers.push({
              ...request,
              owner: target,
              callee: { ...star, name, member },
            });
          continue;
        }
        // Re-exports carry the selected method up to the object that defines it.
        if (
          member !== undefined &&
          entry?.imported &&
          !entry.members?.has(member)
        ) {
          refs.renderers.push({
            ...request,
            owner: target,
            callee: selectMember(entry.imported, member),
          });
          continue;
        }
        const value =
          member === undefined ? entry : entry?.members?.get(member);
        if (value?.fn) parameter(value.fn, index, target, property);
        if (value?.imported)
          refs.renderers.push({
            ...request,
            owner: target,
            callee: value.imported,
          });
      }
    }
  }
}
