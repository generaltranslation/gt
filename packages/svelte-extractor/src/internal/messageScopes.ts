import { messageHelper, type GTBindings } from './imports.js';
import { getStaticExpressionValue } from './translation.js';
import type { SvelteNode, SvelteRoot } from './types.js';

type Scope = {
  parent?: Scope;
  bindings: Map<string, Binding | undefined>;
  functionScope?: Scope;
};

type Helper = { name: string; configured?: SvelteNode; placeholder?: true };
type Binding = Helper | { init: SvelteNode; scope: Scope };

type Site = {
  node: SvelteNode;
  scope: Scope;
};

function childScope(parent: Scope): Scope {
  return {
    parent,
    bindings: new Map(),
    functionScope: parent.functionScope ?? parent,
  };
}

function bind(scope: Scope, pattern: unknown, binding?: Binding): void {
  if (!pattern) return;
  const node = pattern as SvelteNode;
  switch (node.type) {
    case 'Identifier':
      scope.bindings.set(node.name as string, binding);
      break;
    case 'RestElement':
      bind(scope, node.argument);
      break;
    case 'AssignmentPattern':
      bind(scope, node.left);
      break;
    case 'ObjectExpression':
    case 'ObjectPattern':
      for (const prop of node.properties as SvelteNode[]) {
        bind(scope, prop.type === 'RestElement' ? prop.argument : prop.value);
      }
      break;
    case 'ArrayExpression':
    case 'ArrayPattern':
      for (const item of node.elements as SvelteNode[]) bind(scope, item);
  }
}

const SKIPPED_KEYS = new Set(['metadata', 'loc', 'name_loc', 'parent']);

/** Collect scopes before resolving references: even a later declaration shadows an outer tag. */
export function messageSites(
  root: SvelteRoot,
  imports: GTBindings['messageImports']
): Site[] {
  const sites: Site[] = [];
  if (!imports.size) return sites;
  const moduleScope: Scope = { bindings: new Map() };
  const instance: Scope = { parent: moduleScope, bindings: new Map() };
  walk(root.module?.content.body, moduleScope);
  walk(root.instance?.content.body, instance);
  walk(root.fragment, instance);
  return sites;

  function walk(value: unknown, scope: Scope, parent?: SvelteNode): void {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, scope, parent);
      return;
    }
    const node = value as SvelteNode;
    switch (node.type) {
      case 'ImportDeclaration':
        if (node.importKind === 'type') return;
        for (const specifier of node.specifiers as SvelteNode[]) {
          if (specifier.importKind === 'type') continue;
          const name = imports.get(specifier);
          bind(scope, specifier.local, name ? { name } : undefined);
        }
        return;
      case 'VariableDeclaration':
        for (const declaration of node.declarations as SvelteNode[]) {
          const init = declaration.init as SvelteNode | null;
          bind(
            node.kind === 'var' ? (scope.functionScope ?? scope) : scope,
            declaration.id,
            init ? { init, scope } : undefined
          );
        }
        break;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.type === 'FunctionDeclaration') bind(scope, node.id);
        scope = { parent: scope, bindings: new Map() };
        if (node.type === 'FunctionExpression') bind(scope, node.id);
        for (const param of node.params as SvelteNode[]) bind(scope, param);
        break;
      case 'ClassDeclaration':
        bind(scope, node.id);
        break;
      case 'ClassExpression':
        scope = childScope(scope);
        bind(scope, node.id);
        break;
      case 'BlockStatement':
      case 'StaticBlock':
      case 'ForStatement':
      case 'ForOfStatement':
      case 'ForInStatement':
      case 'SwitchStatement':
        scope = childScope(scope);
        break;
      case 'CatchClause':
        scope = childScope(scope);
        bind(scope, node.param);
        break;
      case 'EachBlock': {
        walk(node.expression, scope);
        walk(node.fallback, scope);
        const each = childScope(scope);
        bind(each, node.context);
        if (node.index) each.bindings.set(node.index as string, undefined);
        walk(node.key, each);
        walk(node.body, each);
        return;
      }
      case 'SnippetBlock':
        bind(scope, node.expression);
        scope = childScope(scope);
        for (const param of node.parameters as SvelteNode[]) bind(scope, param);
        break;
      case 'Fragment':
        scope = childScope(scope);
        if (parent?.type === 'AwaitBlock') {
          if (node === parent.then) bind(scope, parent.value);
          if (node === parent.catch) bind(scope, parent.error);
        }
        for (const attr of (parent?.attributes as SvelteNode[] | undefined) ??
          []) {
          if (attr.type !== 'LetDirective') continue;
          if (attr.expression) bind(scope, attr.expression);
          else scope.bindings.set(attr.name as string, undefined);
        }
        break;
      case 'CallExpression':
        if (parent?.type === 'TaggedTemplateExpression' && parent.tag === node)
          break;
        sites.push({ node, scope });
        break;
      case 'TaggedTemplateExpression':
        sites.push({ node, scope });
        break;
    }
    for (const key in node) {
      if (!SKIPPED_KEYS.has(key)) walk(node[key], scope, node);
    }
  }
}

export function resolveHelper(
  scope: Scope,
  local: string,
  seen = new Set<SvelteNode>()
): Helper | undefined {
  const dot = local.indexOf('.');
  const base = dot < 0 ? local : local.slice(0, dot);
  for (
    let current: Scope | undefined = scope;
    current;
    current = current.parent
  ) {
    if (!current.bindings.has(base)) continue;
    const binding = current.bindings.get(base);
    if (!binding) return;
    const helper =
      'name' in binding
        ? binding
        : resolveTag(binding.scope, binding.init, seen);
    if (dot < 0 || !helper) return helper;
    const name = messageHelper(helper.name, local.slice(dot + 1));
    return name ? { name } : undefined;
  }
}

export function literalMessage(args: SvelteNode[]): string | undefined {
  const [arg] = args;
  const text =
    args.length === 1 && arg ? getStaticExpressionValue(arg) : undefined;
  return typeof text === 'string' ? text : undefined;
}

export function resolveTag(
  scope: Scope,
  node: SvelteNode,
  seen = new Set<SvelteNode>()
): Helper | undefined {
  if (seen.has(node)) return;
  seen.add(node);
  switch (node.type) {
    case 'Identifier':
      return resolveHelper(scope, node.name as string, seen);
    case 'MemberExpression': {
      const object = node.object as SvelteNode & { name: string };
      if (node.computed || object.type !== 'Identifier') return;
      const property = node.property as { name: string };
      return resolveHelper(scope, `${object.name}.${property.name}`, seen);
    }
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return resolveTag(scope, node.expression as SvelteNode, seen);
    case 'AwaitExpression':
      return resolveTag(scope, node.argument as SvelteNode, seen);
    case 'TaggedTemplateExpression': {
      const tag = resolveTag(scope, node.tag as SvelteNode, seen);
      if (tag?.name === 'part') return { name: tag.name, placeholder: true };
      return;
    }
    case 'CallExpression': {
      const callee = resolveTag(scope, node.callee as SvelteNode, seen);
      if (callee?.name === 'useGT' || callee?.name === 'getGT')
        return { name: 't' };
      if (callee?.name === 't' || callee?.name === 'msg') {
        if (
          callee.name === 'msg' &&
          literalMessage(node.arguments as SvelteNode[]) !== undefined
        ) {
          return;
        }
        return { name: callee.name, configured: node };
      }
      if (callee) return { name: callee.name, placeholder: true };
    }
  }
}
