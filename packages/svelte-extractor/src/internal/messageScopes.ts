import { messageHelper, type GTBindings } from './imports.js';
import { getStaticExpressionValue } from './translation.js';
import type { SvelteNode, SvelteRoot } from './types.js';

type Scope = {
  parent?: Scope;
  bindings: Map<string, Binding | undefined>;
  functionScope?: Scope;
};

type Helper = {
  name: string;
  configured?: SvelteNode;
  placeholder?: true;
  unstable?: boolean;
};
type Binding = Helper | { init: SvelteNode; scope: Scope; unstable?: boolean };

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

function visitTargets(
  pattern: unknown,
  visit: (node: SvelteNode) => void
): void {
  if (!pattern) return;
  const node = pattern as SvelteNode;
  switch (node.type) {
    case 'Identifier':
    case 'MemberExpression':
      visit(node);
      break;
    case 'RestElement':
      visitTargets(node.argument, visit);
      break;
    case 'AssignmentPattern':
      visitTargets(node.left, visit);
      break;
    case 'ObjectExpression':
    case 'ObjectPattern':
      for (const prop of node.properties as SvelteNode[]) {
        visitTargets(prop.type === 'RestElement' ? prop : prop.value, visit);
      }
      break;
    case 'ArrayExpression':
    case 'ArrayPattern':
      for (const item of node.elements as SvelteNode[])
        visitTargets(item, visit);
  }
}

function bind(scope: Scope, pattern: unknown, binding?: Binding): void {
  visitTargets(pattern, (node) => {
    if (node.type === 'Identifier')
      scope.bindings.set(
        node.name as string,
        node === pattern ? binding : undefined
      );
  });
}

const SKIPPED_KEYS = new Set(['metadata', 'loc', 'name_loc', 'parent']);

/** Collect scopes before resolving references: even a later declaration shadows an outer tag. */
export function messageSites(
  root: SvelteRoot,
  imports: GTBindings['messageImports']
): Site[] {
  const sites: Site[] = [];
  if (!imports.size) return sites;
  const functions = new Map<SvelteNode, Scope>();
  const writes: Site[] = [];
  const moduleScope: Scope = { bindings: new Map() };
  const instance: Scope = { parent: moduleScope, bindings: new Map() };
  walk(root.module?.content.body, moduleScope);
  walk(root.instance?.content.body, instance);
  walk(root.fragment, instance);

  // Resolve calls after the walk so hoisted declarations and shadowing are known.
  let pending: {
    arg: SvelteNode;
    scope: Scope;
    param: SvelteNode;
    target: Scope;
  }[] = [];
  for (const { node, scope } of sites) {
    if (node.type !== 'CallExpression') continue;
    const callee = unwrap(node.callee as SvelteNode);
    const args = node.arguments as SvelteNode[];
    if (!resolveTag(scope, callee) && !isValueRune(scope, callee)) {
      for (const arg of args) {
        const object = storedObject(scope, arg);
        if (object) object.binding.unstable = true;
      }
    }
    if (callee.type !== 'Identifier') continue;
    const binding = lookup(scope, callee.name as string);
    if (!binding || !('init' in binding)) continue;
    const target = functions.get(binding.init);
    if (!target) continue;
    for (const [index, param] of (
      binding.init.params as SvelteNode[]
    ).entries()) {
      const arg = args[index];
      if (arg && param.type === 'Identifier')
        pending.push({ arg, scope, param, target });
    }
  }
  // An earlier call may forward a parameter bound by a later call.
  while (pending.length) {
    const unresolved: typeof pending = [];
    for (const call of pending) {
      const { arg, scope, param, target } = call;
      const tag = resolveTag(scope, arg);
      if (tag?.name !== 't' && tag?.name !== 'msg') {
        unresolved.push(call);
        continue;
      }
      const previous = resolveHelper(target, param.name as string);
      if (!previous) bind(target, param, { init: arg, scope });
      else if (
        previous.name !== tag.name ||
        previous.configured !== tag.configured
      )
        writes.push({ node: param, scope: target });
    }
    if (unresolved.length === pending.length) break;
    pending = unresolved;
  }
  for (const { node, scope } of writes) {
    const target =
      node.type === 'MemberExpression' ? (node.object as SvelteNode) : node;
    const object = storedObject(scope, target);
    if (object) object.binding.unstable = true;
    if (node.type === 'Identifier') {
      const binding = lookup(scope, node.name as string);
      if (binding) binding.unstable = true;
    }
  }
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
        if (node.type === 'FunctionDeclaration')
          bind(scope, node.id, { init: node, scope });
        scope = { parent: scope, bindings: new Map() };
        functions.set(node, scope);
        if (node.type === 'FunctionExpression') bind(scope, node.id);
        for (const param of node.params as SvelteNode[]) bind(scope, param);
        break;
      case 'AssignmentExpression':
        visitTargets(node.left, (target) =>
          writes.push({ node: target, scope })
        );
        break;
      case 'UpdateExpression':
      case 'UnaryExpression':
        if (node.type === 'UpdateExpression' || node.operator === 'delete')
          writes.push({ node: node.argument as SvelteNode, scope });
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

function bindingScope(scope: Scope, name: string): Scope | undefined {
  for (
    let current: Scope | undefined = scope;
    current;
    current = current.parent
  ) {
    if (current.bindings.has(name)) return current;
  }
}

function lookup(scope: Scope, name: string): Binding | undefined {
  return bindingScope(scope, name)?.bindings.get(name);
}

function isValueRune(scope: Scope, callee: SvelteNode): boolean {
  return (
    callee.type === 'Identifier' &&
    (callee.name === '$state' || callee.name === '$derived') &&
    !bindingScope(scope, callee.name)
  );
}

function storedObject(scope: Scope, node: SvelteNode | string) {
  const seen = new Set<Binding>();
  while (typeof node === 'string' || node.type === 'Identifier') {
    const binding = lookup(
      scope,
      typeof node === 'string' ? node : (node.name as string)
    );
    if (!binding || !('init' in binding) || seen.has(binding)) return;
    seen.add(binding);
    node = unwrap(binding.init);
    scope = binding.scope;
    if (
      node.type === 'CallExpression' &&
      isValueRune(scope, node.callee as SvelteNode)
    ) {
      const [arg] = node.arguments as SvelteNode[];
      if (!arg) return;
      node = unwrap(arg);
    }
    if (node.type === 'ObjectExpression') return { binding, node };
  }
}

export function resolveVariable(
  scope: Scope,
  local: string,
  source: string
): string | null | undefined {
  const object = storedObject(scope, local);
  if (!object) return;
  const { binding, node } = object;
  return binding.unstable ? null : source.slice(node.start, node.end);
}

export function resolveHelper(
  scope: Scope,
  local: string,
  seen = new Set<SvelteNode>()
): Helper | undefined {
  const dot = local.indexOf('.');
  const binding = lookup(scope, dot < 0 ? local : local.slice(0, dot));
  if (!binding) return;
  const helper =
    'name' in binding ? binding : resolveTag(binding.scope, binding.init, seen);
  if (!helper) return;
  if (binding.unstable) return { ...helper, unstable: true };
  if (dot < 0) return helper;
  const name = messageHelper(helper.name, local.slice(dot + 1));
  return name ? { name } : undefined;
}

function unwrap(node: SvelteNode): SvelteNode {
  switch (node.type) {
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return unwrap(node.expression as SvelteNode);
    default:
      return node;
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
  node = unwrap(node);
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
    case 'AwaitExpression':
      return resolveTag(scope, node.argument as SvelteNode, seen);
    case 'TaggedTemplateExpression': {
      const tag = resolveTag(scope, node.tag as SvelteNode, seen);
      if (tag?.name === 'part') return { name: tag.name, placeholder: true };
      return;
    }
    case 'CallExpression': {
      const callee = resolveTag(scope, node.callee as SvelteNode, seen);
      if (callee?.unstable) return callee;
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
