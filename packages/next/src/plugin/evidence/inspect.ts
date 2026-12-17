import { statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parse } from '@babel/parser';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import traverseModule, { type NodePath } from '@babel/traverse';
import { readSource, type SourceFile } from './manifest';
import { fail } from './scope';

// Node's ESM loader exposes Babel's CommonJS default on the module object.
const traverse = (
  'default' in traverseModule ? traverseModule.default : traverseModule
) as typeof traverseModule;

function parseSource(source: string, file: SourceFile) {
  try {
    return parse(source, {
      sourceType: 'unambiguous',
      plugins: [
        'decorators-legacy',
        'decoratorAutoAccessors',
        'typescript',
        ...(/\.[cm]?ts$/.test(file.path) ? [] : ['jsx' as const]),
      ],
    });
  } catch {
    fail('Could not parse translation expressions', file.path);
  }
}

// A namespace import takes its export name from the next static property.
type Origin = { source: string; name?: string };

function importedValue(path: NodePath): Origin | undefined {
  const parent = path.parentPath;
  if (!parent?.isImportDeclaration() || parent.node.importKind === 'type')
    return;
  const source = parent.node.source.value;
  if (path.isImportNamespaceSpecifier()) return { source };
  if (path.isImportDefaultSpecifier()) return { source, name: 'default' };
  if (path.isImportSpecifier() && path.node.importKind !== 'type') {
    const { imported } = path.node;
    return {
      source,
      name: imported.type === 'Identifier' ? imported.name : imported.value,
    };
  }
}

function reexports(source: string, file: SourceFile) {
  const exports = new Map<string, Origin>();
  function forward(path: NodePath, local: string, exported: string) {
    const binding = path.scope.getBinding(local);
    if (!binding || binding.constantViolations.length) return;
    const origin = importedValue(binding.path);
    if (origin) exports.set(exported, origin);
  }
  traverse(parseSource(source, file), {
    ExportDefaultDeclaration(path) {
      const value = path.node.declaration;
      if (path.parentPath.isProgram() && value.type === 'Identifier')
        forward(path, value.name, 'default');
    },
    ExportNamedDeclaration(path) {
      if (!path.parentPath.isProgram() || path.node.exportKind === 'type')
        return;
      const source = path.node.source?.value;
      for (const specifier of path.node.specifiers) {
        if (specifier.type === 'ExportNamespaceSpecifier' && source) {
          exports.set(specifier.exported.name, { source });
        }
        if (
          specifier.type !== 'ExportSpecifier' ||
          specifier.exportKind === 'type'
        )
          continue;
        const { exported, local } = specifier;
        const name =
          exported.type === 'Identifier' ? exported.name : exported.value;
        if (source !== undefined)
          exports.set(name, { source, name: local.name });
        else forward(path, local.name, name);
      }
    },
  });
  return exports;
}

function relativeModule(
  root: string,
  files: ReadonlyMap<string, SourceFile>,
  file: string,
  source: string
) {
  const [first] = source.split('/', 1);
  if (first !== '.' && first !== '..') return;
  const target = posix.join(posix.dirname(file), source);
  const directory =
    source.endsWith('/') || ['.', '..'].includes(posix.basename(source));
  const exact = !directory && files.get(target);
  if (exact) return exact;
  // Turbopack can resolve a sibling .mjs before the index chosen by the CLI.
  const index = posix.join(target, 'index');
  const bases = directory ? [index] : [target, index];
  const candidates = bases.flatMap((base) =>
    ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.mts', '.cts', '.json'].map(
      (extension) => base + extension
    )
  );
  const match = candidates.find((path) => files.has(path));
  if (
    match &&
    !candidates.some(
      (path) =>
        path !== match &&
        statSync(join(root, path), { throwIfNoEntry: false })?.isFile()
    )
  )
    return files.get(match);
}

function messageResolver(root: string, files: ReadonlyMap<string, SourceFile>) {
  const modules = new Map<string, Map<string, Origin>>();
  return (file: string, origin: Origin, properties: string[]) => {
    const seen = new Set<Origin>();
    while (!seen.has(origin)) {
      seen.add(origin);
      const name = origin.name ?? properties.pop();
      if (!name) return false;
      if (isGTMessageImportSource(origin.source))
        return name === 'msg' && !properties.length;
      const target = relativeModule(root, files, file, origin.source);
      if (!target) return false;
      file = target.path;
      let exports = modules.get(file);
      if (!exports) {
        exports = reexports(readSource(root, target), target);
        modules.set(file, exports);
      }
      const next = exports.get(name);
      if (!next) return false;
      origin = next;
    }
    return false;
  };
}

function isMessageCall(
  path: NodePath,
  file: string,
  isMessage: ReturnType<typeof messageResolver>
) {
  if (!path.isCallExpression()) return false;
  const args = path.get('arguments');
  const [arg] = args;
  if (
    args.length !== 1 ||
    !arg ||
    !(
      arg.isStringLiteral() ||
      (arg.isTemplateLiteral() && !arg.node.expressions.length)
    )
  )
    return false;
  let ref: NodePath = path.get('callee');
  const seen = new Set<NodePath>();
  const properties: string[] = [];
  while (ref.isIdentifier() || ref.isMemberExpression()) {
    if (ref.isMemberExpression()) {
      const { computed, property } = ref.node;
      if (computed || property.type !== 'Identifier') return false;
      properties.push(property.name);
      ref = ref.get('object');
      continue;
    }
    const binding = ref.scope.getBinding(ref.node.name);
    if (!binding || binding.constantViolations.length || seen.has(binding.path))
      return false;
    const declaration = binding.path;
    const origin = importedValue(declaration);
    if (origin) return isMessage(file, origin, properties);
    if (
      !['const', 'let', 'var'].includes(binding.kind) ||
      !declaration.isVariableDeclarator() ||
      !declaration.get('id').isIdentifier()
    )
      return false;
    seen.add(declaration);
    const init = declaration.get('init');
    if (!init.isExpression()) return false;
    ref = init;
    // These TypeScript wrappers preserve the value of the alias at runtime.
    while (
      ref.isTSAsExpression() ||
      ref.isTSNonNullExpression() ||
      ref.isTSSatisfiesExpression() ||
      ref.isTSTypeAssertion()
    )
      ref = ref.get('expression') as NodePath;
  }
  return false;
}

// SSR can contain client components, so a server chunk alone cannot establish this.
function usesServerTag(path: NodePath) {
  if (!path.isTaggedTemplateExpression()) return false;
  const tag = path.get('tag');
  const ref = tag.isCallExpression() ? tag.get('callee') : tag;
  if (!ref.isIdentifier()) return false;
  const binding = ref.scope.getBinding(ref.node.name);
  if (
    binding?.kind !== 'const' ||
    !binding.constant ||
    !binding.path.isVariableDeclarator() ||
    !binding.path.get('id').isIdentifier()
  )
    return false;
  const init = binding.path.get('init');
  if (!init.isAwaitExpression()) return false;
  const call = init.get('argument');
  if (!call.isCallExpression() || call.node.callee.type !== 'Identifier')
    return false;
  const imported = call.scope.getBinding(call.node.callee.name);
  if (
    !imported ||
    imported.constantViolations.length ||
    !imported.path.isImportSpecifier() ||
    imported.path.node.importKind === 'type' ||
    imported.path.node.imported.type !== 'Identifier' ||
    imported.path.node.imported.name !== 'getGT'
  )
    return false;
  const declaration = imported.path.parentPath;
  return (
    declaration.isImportDeclaration() &&
    declaration.node.importKind !== 'type' &&
    declaration.node.source.value === 'gt-next/server'
  );
}

export function inspectSources(
  root: string,
  files: ReadonlyMap<string, SourceFile>
) {
  const serverOnly = new Set<string>();
  const statements: string[] = [];
  const isMessage = messageResolver(root, files);
  for (const file of files.values())
    inspectSource(
      readSource(root, file),
      file,
      serverOnly,
      statements,
      isMessage
    );
  return { serverOnly, statements };
}

function inspectSource(
  source: string,
  file: SourceFile,
  serverOnly: Set<string>,
  statements: string[],
  isMessage: ReturnType<typeof messageResolver>
) {
  if (!file.sites.length) return;
  const ast = parseSource(source, file);
  const remaining = new Map(
    file.sites.map((site) => [site.start + ':' + site.end, site])
  );
  function inspect(path: NodePath) {
    const key = path.node.start + ':' + path.node.end;
    const site = remaining.get(key);
    if (!site) return;
    if (
      path.isCallExpression() &&
      (site.kind !== 'deferred' || !isMessageCall(path, file.path, isMessage))
    )
      return;
    remaining.delete(key);
    const parent = path.parentPath;
    const braces =
      parent?.isJSXElement() ||
      parent?.isJSXFragment() ||
      parent?.isJSXAttribute();
    if (Boolean(site.jsxChild) !== Boolean(braces))
      fail('Invalid JSX translation context', file.path);
    if (
      path.scope.getBinding('globalThis') ||
      path.findParent((p) => p.isWithStatement())
    )
      fail('Translation evidence requires an unshadowed globalThis', file.path);
    if (site.kind === 'direct' && usesServerTag(path)) serverOnly.add(site.id);
    // A leading "(" can continue a preceding semicolonless statement.
    const statement = path.findParent((p) => p.isExpressionStatement());
    if (statement?.inList && statement.node.start === site.start)
      statements.push(site.id);
  }
  traverse(ast, {
    CallExpression: inspect,
    TaggedTemplateExpression: inspect,
    JSXElement: inspect,
    // Babel's lexical scope omits TypeScript enums and namespaces with runtime bindings.
    'TSEnumDeclaration|TSModuleDeclaration'(path) {
      if (
        (path.isTSEnumDeclaration() || path.isTSModuleDeclaration()) &&
        path.node.id.type === 'Identifier' &&
        path.node.id.name === 'globalThis'
      )
        fail(
          'Translation evidence requires an unshadowed globalThis',
          file.path
        );
    },
  });
  if (remaining.size)
    fail(
      'Translation offsets must cover a complete tag, literal msg call or JSX element',
      file.path
    );
}
