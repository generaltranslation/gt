import { parse } from '@babel/parser';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import traverseModule, { type NodePath } from '@babel/traverse';
import type { SourceFile } from './manifest';
import { fail } from './scope';

// Node's ESM loader exposes Babel's CommonJS default on the module object.
const traverse = (
  'default' in traverseModule ? traverseModule.default : traverseModule
) as typeof traverseModule;

function isMessageCall(path: NodePath) {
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
  while (ref.isIdentifier()) {
    const binding = ref.scope.getBinding(ref.node.name);
    if (!binding || binding.constantViolations.length || seen.has(binding.path))
      return false;
    const declaration = binding.path;
    if (declaration.isImportSpecifier()) {
      const imported = declaration.node.imported;
      const name =
        imported.type === 'Identifier' ? imported.name : imported.value;
      const parent = declaration.parentPath;
      return (
        name === 'msg' &&
        declaration.node.importKind !== 'type' &&
        parent.isImportDeclaration() &&
        parent.node.importKind !== 'type' &&
        isGTMessageImportSource(parent.node.source.value)
      );
    }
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

export function inspectSource(
  source: string,
  file: SourceFile,
  serverOnly: Set<string>,
  statements: string[]
) {
  if (!file.sites.length) return;
  let ast;
  try {
    ast = parse(source, {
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
  const remaining = new Map(
    file.sites.map((site) => [site.start + ':' + site.end, site])
  );
  function inspect(path: NodePath) {
    const key = path.node.start + ':' + path.node.end;
    const site = remaining.get(key);
    if (!site) return;
    if (
      path.isCallExpression() &&
      (site.kind !== 'deferred' || !isMessageCall(path))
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
