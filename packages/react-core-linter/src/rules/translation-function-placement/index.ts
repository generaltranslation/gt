import {
  ASTUtils,
  AST_NODE_TYPES,
  ESLintUtils,
  TSESTree,
} from '@typescript-eslint/utils';
import {
  GTLibrary,
  RULE_URL,
  isGTLibrarySource,
} from '../../utils/constants.js';

const createRule = ESLintUtils.RuleCreator((name) => `${RULE_URL}${name}`);

// Each function that reads the current request or browser, and the hook
// components use instead.
const HOOKS: Record<string, string> = {
  getGT: 'useGT',
  getMessages: 'useMessages',
  getTranslations: 'useTranslations',
  getLocale: 'useLocale',
  getRegion: 'useRegion',
  getEnableI18n: 'useEnableI18n',
};

// The exported t and m, which render the current locale outside components, and the hook that returns each inside them.
const EXPORTED: Record<string, string> = { t: 'useGT', m: 'useMessages' };

// The getters of gt-next are checked at module scope only: they are server-only, and valid in async Server Components.
// Each library also covers its /compat entry, which has getTranslations().
const DEFAULT_LIBS: GTLibrary[] = [
  'gt-tanstack-start',
  'gt-react',
  'gt-react-native',
  'gt-next',
];

type FunctionNode =
  | TSESTree.FunctionDeclaration
  | TSESTree.FunctionExpression
  | TSESTree.ArrowFunctionExpression;

function isFunction(node: TSESTree.Node): node is FunctionNode {
  return (
    node.type === AST_NODE_TYPES.FunctionDeclaration ||
    node.type === AST_NODE_TYPES.FunctionExpression ||
    node.type === AST_NODE_TYPES.ArrowFunctionExpression
  );
}

function getEnclosingFunction(node: TSESTree.Node): FunctionNode | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return parent;
  }
  return undefined;
}

function getCalleeName(callee: TSESTree.Expression): string | undefined {
  if (callee.type === AST_NODE_TYPES.Identifier) return callee.name;
  if (
    callee.type === AST_NODE_TYPES.MemberExpression &&
    callee.property.type === AST_NODE_TYPES.Identifier
  ) {
    return callee.property.name;
  }
  return undefined;
}

// Names as eslint-plugin-react-hooks reads them.
const isHookName = (name: string) => /^use[A-Z0-9]/.test(name);

// React's hooks that call their callback during render or as an effect. Any other hook can keep its callback for an event, as useCallback, useActionState and a hook such as useOnClickOutside do.
const RENDER_OR_EFFECT_HOOKS = new Set([
  'useMemo',
  'useState',
  'useReducer',
  'useEffect',
  'useLayoutEffect',
  'useInsertionEffect',
  'useImperativeHandle',
  'useSyncExternalStore',
]);

// Array methods, which call their callback before they return.
const ARRAY_METHODS = new Set([
  'map',
  'flatMap',
  'forEach',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'sort',
  'toSorted',
]);

type TypeWrapper =
  | TSESTree.TSAsExpression
  | TSESTree.TSSatisfiesExpression
  | TSESTree.TSNonNullExpression
  | TSESTree.TSTypeAssertion;

const TYPE_WRAPPERS = new Set<string>([
  AST_NODE_TYPES.TSAsExpression,
  AST_NODE_TYPES.TSSatisfiesExpression,
  AST_NODE_TYPES.TSNonNullExpression,
  AST_NODE_TYPES.TSTypeAssertion,
]);

/** The node with any `as`, `satisfies` or `!` around it, which don't run. */
function withTypeWrappers(node: TSESTree.Node): TSESTree.Node {
  while (node.parent && TYPE_WRAPPERS.has(node.parent.type)) node = node.parent;
  return node;
}

/** Whether the node is passed to a function with one of these names. */
function isArgumentOf(node: TSESTree.Node, names: (name: string) => boolean) {
  const outer = withTypeWrappers(node);
  const { parent } = outer;
  if (parent?.type !== AST_NODE_TYPES.CallExpression) return false;
  if (parent.callee === outer) return false;
  const name = getCalleeName(parent.callee);
  return name !== undefined && names(name);
}

/**
 * Whether the function runs as part of the scope around it: called right
 * where it's defined, like `(() => …)()`, by an array method such as map(),
 * by one of React's hooks during render or as an effect, or as a render prop.
 */
function runsWithEnclosingScope(fn: FunctionNode): boolean {
  const outer = withTypeWrappers(fn);
  return (
    (outer.parent?.type === AST_NODE_TYPES.CallExpression &&
      outer.parent.callee === outer) ||
    isArgumentOf(fn, (name) => RENDER_OR_EFFECT_HOOKS.has(name)) ||
    isArgumentAt(outer, 1, 'useOptimistic') ||
    isArrayCallback(outer) ||
    isRenderProp(fn)
  );
}

/** Whether the node is the argument at `index` of a call of a function with this name. */
function isArgumentAt(node: TSESTree.Node, index: number, name: string) {
  const { parent } = node;
  return (
    parent?.type === AST_NODE_TYPES.CallExpression &&
    parent.arguments[index] === node &&
    getCalleeName(parent.callee) === name
  );
}

/** Whether the callee is `Children` of React, as in `Children.map()` or `React.Children.map()`. */
function isReactChildren(object: TSESTree.Expression): boolean {
  if (object.type === AST_NODE_TYPES.Identifier) {
    return object.name === 'Children';
  }
  return (
    object.type === AST_NODE_TYPES.MemberExpression &&
    object.property.type === AST_NODE_TYPES.Identifier &&
    object.property.name === 'Children'
  );
}

/** Whether the node is the callback of a method such as `items.map()`, or of `Children.map(children, callback)`. A function of that name, like an RxJS operator, may run its callback later. */
function isArrayCallback(node: TSESTree.Node): boolean {
  const { parent } = node;
  if (
    parent?.type !== AST_NODE_TYPES.CallExpression ||
    parent.callee.type !== AST_NODE_TYPES.MemberExpression ||
    parent.callee.property.type !== AST_NODE_TYPES.Identifier ||
    !ARRAY_METHODS.has(parent.callee.property.name)
  ) {
    return false;
  }
  // React's Children helpers take the children first.
  return (
    parent.arguments[isReactChildren(parent.callee.object) ? 1 : 0] === node
  );
}

/**
 * Whether the function is a render prop, which renders with the component
 * that passes it: a function that is a child in JSX, like the child of a
 * context consumer, or one in an attribute that returns JSX, like the
 * `renderItem` of a list. An event handler is in an attribute too, and
 * returns no JSX.
 */
function isRenderProp(fn: FunctionNode): boolean {
  const container = withTypeWrappers(fn).parent;
  if (container?.type !== AST_NODE_TYPES.JSXExpressionContainer) return false;
  return (
    container.parent?.type !== AST_NODE_TYPES.JSXAttribute || returnsJsx(fn)
  );
}

/** Whether the node is in the initializer of an instance field, which runs when the class is constructed and not when it is defined. */
function isInInstanceField(node: TSESTree.Node): boolean {
  for (let child = node; child.parent; child = child.parent) {
    const { parent } = child;
    if (parent.type === AST_NODE_TYPES.PropertyDefinition) {
      // A computed name is evaluated with the class, like a static field.
      return !parent.static && parent.value === child;
    }
  }
  return false;
}

const isUndefined = (node: TSESTree.Node) =>
  node.type === AST_NODE_TYPES.Identifier && node.name === 'undefined';

/** Whether the call can be gt-react-native's `getLocale({ localeStoreKey })`, which reads what is saved under the key and not the locale on screen. Only a call that visibly has no key is checked. */
function mayReadStoredLocale(node: TSESTree.Node): boolean {
  if (node.type !== AST_NODE_TYPES.CallExpression) return false;
  let options: TSESTree.Node | undefined = node.arguments[0];
  while (options && TYPE_WRAPPERS.has(options.type)) {
    options = (options as TypeWrapper).expression;
  }
  if (!options || isUndefined(options)) return false;
  // A variable can hold a key.
  if (options.type !== AST_NODE_TYPES.ObjectExpression) return true;
  return options.properties.some(
    (property) =>
      property.type !== AST_NODE_TYPES.Property ||
      (!isUndefined(property.value) &&
        ((property.key.type === AST_NODE_TYPES.Identifier &&
          property.key.name === 'localeStoreKey') ||
          (property.key.type === AST_NODE_TYPES.Literal &&
            property.key.value === 'localeStoreKey')))
  );
}

const isComponentWrapper = (name: string) =>
  name === 'memo' || name === 'forwardRef';

/**
 * The name a function is declared or assigned under, looking through memo()
 * and forwardRef(). A function expression's own name, as in
 * `component: function render() {}`, is only a fallback.
 */
function getFunctionName(fn: FunctionNode): string | undefined {
  if (fn.type === AST_NODE_TYPES.FunctionDeclaration) return fn.id?.name;
  let node = withTypeWrappers(fn);
  while (isArgumentOf(node, isComponentWrapper)) {
    node = withTypeWrappers(node.parent as TSESTree.Node);
  }
  const { parent } = node;
  if (
    parent?.type === AST_NODE_TYPES.VariableDeclarator &&
    parent.id.type === AST_NODE_TYPES.Identifier
  ) {
    return parent.id.name;
  }
  if (
    parent?.type === AST_NODE_TYPES.Property &&
    parent.key.type === AST_NODE_TYPES.Identifier
  ) {
    return parent.key.name;
  }
  return fn.id?.name;
}

/**
 * Components start with a capital letter, hooks with use. Route options such
 * as component and pendingComponent take components too.
 */
function rendersDuringRender(name: string): boolean {
  return (
    /^[A-Z]/.test(name) ||
    isHookName(name) ||
    name === 'component' ||
    name.endsWith('Component')
  );
}

function isJsx(node: TSESTree.Node | null | undefined): boolean {
  if (!node) return false;
  if (TYPE_WRAPPERS.has(node.type))
    return isJsx((node as TypeWrapper).expression);
  if (node.type === AST_NODE_TYPES.ConditionalExpression) {
    return isJsx(node.consequent) || isJsx(node.alternate);
  }
  if (node.type === AST_NODE_TYPES.LogicalExpression) return isJsx(node.right);
  return (
    node.type === AST_NODE_TYPES.JSXElement ||
    node.type === AST_NODE_TYPES.JSXFragment
  );
}

/** Whether the function itself, not a nested one, returns JSX. */
function returnsJsx(fn: FunctionNode): boolean {
  if (fn.body.type !== AST_NODE_TYPES.BlockStatement) return isJsx(fn.body);
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (!value || typeof value !== 'object' || !('type' in value)) {
      return false;
    }
    const node = value as TSESTree.Node;
    if (node.type === AST_NODE_TYPES.ReturnStatement) {
      return isJsx(node.argument);
    }
    if (isFunction(node)) return false;
    return Object.entries(node).some(
      ([key, child]) => key !== 'parent' && visit(child)
    );
  };
  return visit(fn.body.body);
}

/**
 * Whether the function renders: memo() and forwardRef() take components
 * whatever their names.
 */
function isComponentOrHook(fn: FunctionNode): boolean {
  if (isArgumentOf(fn, isComponentWrapper)) return true;
  const name = getFunctionName(fn);
  return (
    (name !== undefined && rendersDuringRender(name)) ||
    isAnonymousDefaultComponent(fn)
  );
}

/** An unnamed `export default` function that renders, such as a page. */
function isAnonymousDefaultComponent(fn: FunctionNode): boolean {
  return (
    !fn.id &&
    withTypeWrappers(fn).parent?.type ===
      AST_NODE_TYPES.ExportDefaultDeclaration &&
    returnsJsx(fn)
  );
}

export const translationFunctionPlacement = createRule({
  name: 'translation-function-placement',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Call getGT() and the other functions that read the current locale, and the exported t and m, outside components and not at module scope. In components and hooks, use the hooks.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          libs: {
            type: 'array',
            items: {
              type: 'string',
            },
            description:
              'List of library modules whose translation functions to check. Each also covers its /compat entry.',
          },
          spa: {
            type: 'boolean',
            description:
              'Whether the app is set up with initializeGTSPA(), which loads the translations before any module renders and reloads the page to change locale: allows the exported t and m at module scope and in components.',
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      moduleScope:
        '{{name}}() reads the locale of the current request or browser, so at module scope it runs once and reuses that locale from then on. Call it where the text is needed, such as a route loader, head data, a server function or an event handler.',
      inComponent:
        "{{name}}() is for code outside components, such as route loaders, head data, server functions and event handlers. In components and hooks, use {{hook}}() from '{{source}}' instead.",
      exportedAtModuleScope:
        'The exported {{name}} renders once at module scope, in the locale of that moment, and what it rendered does not change when the locale does. Write the message with msg() and render it with m() where it is shown. In an app set up with initializeGTSPA(), which reloads the page to change locale, turn on the spa option of this rule.',
      inAsyncComponent:
        "{{name}} is for code outside components, and an async component can call no hook. Use {{hook}}() from '{{source}}' in a component that it renders.",
      exportedInComponent:
        "The exported {{name}} is for code outside components, such as an event handler or a store: it does not render the component again when the locale changes. In components and hooks, use {{hook}}() from '{{source}}' instead.",
    },
  },
  defaultOptions: [{ libs: DEFAULT_LIBS, spa: false }],
  create(context, [options]) {
    const { libs = DEFAULT_LIBS, spa = false } = options;

    /** The source of the import that binds the identifier, if any. */
    function getImportSource(
      identifier: TSESTree.Identifier
    ): string | undefined {
      const [def] =
        ASTUtils.findVariable(
          context.sourceCode.getScope(identifier),
          identifier.name
        )?.defs ?? [];
      return def?.type === 'ImportBinding' &&
        def.parent.type === AST_NODE_TYPES.ImportDeclaration
        ? def.parent.source.value
        : undefined;
    }

    // gt-next's getters come from its server entry.
    const isCheckedSource = (source: string) =>
      isGTLibrarySource(libs, source) ||
      (source === 'gt-next/server' && libs.includes('gt-next'));

    /** The import from one of the libraries that binds the identifier, if any. */
    function findImport(identifier: TSESTree.Identifier) {
      const [def] =
        ASTUtils.findVariable(
          context.sourceCode.getScope(identifier),
          identifier.name
        )?.defs ?? [];
      return def?.type === 'ImportBinding' &&
        def.parent.type === AST_NODE_TYPES.ImportDeclaration &&
        isCheckedSource(def.parent.source.value)
        ? def.node
        : undefined;
    }

    /**
     * The name an expression is imported under from one of the libraries: a
     * named import, or a member of a namespace import, like `i18n.getLocale`
     * after `import * as i18n from 'gt-tanstack-start'`.
     */
    function getImportedName(
      expression: TSESTree.Expression
    ): string | undefined {
      if (expression.type === AST_NODE_TYPES.Identifier) {
        const specifier = findImport(expression);
        if (specifier?.type !== AST_NODE_TYPES.ImportSpecifier)
          return undefined;
        const { imported } = specifier;
        return imported.type === AST_NODE_TYPES.Identifier
          ? imported.name
          : imported.value;
      }
      if (
        expression.type !== AST_NODE_TYPES.MemberExpression ||
        expression.computed ||
        expression.object.type !== AST_NODE_TYPES.Identifier ||
        expression.property.type !== AST_NODE_TYPES.Identifier
      ) {
        return undefined;
      }
      return findImport(expression.object)?.type ===
        AST_NODE_TYPES.ImportNamespaceSpecifier
        ? expression.property.name
        : undefined;
    }

    /**
     * Reports a use at module scope or in a component or hook.
     * @param node The use: a call, or the tagged template of a t
     * @param callee What names the function: an import, or a member of a namespace import
     */
    function check(
      node: TSESTree.Node,
      callee: TSESTree.Expression,
      name: string
    ): void {
      const hook = HOOKS[name] ?? EXPORTED[name];
      if (!hook) return;
      if (name === 'getLocale' && mayReadStoredLocale(node)) return;
      const exported = name in EXPORTED;
      const binding =
        callee.type === AST_NODE_TYPES.MemberExpression
          ? callee.object
          : callee;
      const source =
        binding.type === AST_NODE_TYPES.Identifier
          ? getImportSource(binding)
          : undefined;
      // An app that reloads the page to change locale renders each of them once in the right locale, wherever it is.
      if (exported && spa) return;
      let fn = getEnclosingFunction(node);
      let renders = false;
      while (fn && runsWithEnclosingScope(fn)) {
        renders ||= isRenderProp(fn);
        fn = getEnclosingFunction(fn);
      }
      if (!fn && !renders) {
        if (isInInstanceField(node)) return;
        context.report({
          node,
          messageId: exported ? 'exportedAtModuleScope' : 'moduleScope',
          data: { name },
        });
        return;
      }
      // A render prop of an element made at module scope renders with whatever shows the element.
      if (fn && !isComponentOrHook(fn)) return;
      // gt-next's getters are server-only, and valid in async Server Components.
      if (!exported && source?.startsWith('gt-next')) return;
      if (fn?.async) {
        context.report({
          node,
          messageId: 'inAsyncComponent',
          data: {
            name: exported ? `The exported ${name}` : `${name}()`,
            hook,
            source,
          },
        });
        return;
      }
      context.report({
        node,
        messageId: exported ? 'exportedInComponent' : 'inComponent',
        // The hook comes from the same entry as the function.
        data: { name, hook, source },
      });
    }

    /** What names the function behind a tag: the callee of `t(options)`, also through `const nav = t(options)`. */
    function unwrapTag(tag: TSESTree.Expression): TSESTree.Expression {
      if (tag.type === AST_NODE_TYPES.CallExpression) return tag.callee;
      if (tag.type !== AST_NODE_TYPES.Identifier) return tag;
      const [def] =
        ASTUtils.findVariable(context.sourceCode.getScope(tag), tag.name)
          ?.defs ?? [];
      const init =
        def?.type === 'Variable' &&
        def.parent.type === AST_NODE_TYPES.VariableDeclaration &&
        def.parent.kind === 'const'
          ? def.node.init
          : undefined;
      return init?.type === AST_NODE_TYPES.CallExpression ? init.callee : tag;
    }

    return {
      CallExpression(node: TSESTree.CallExpression) {
        const name = getImportedName(node.callee);
        // A t renders where its template is, which the tagged template below reports.
        if (name && name !== 't') check(node, node.callee, name);
      },
      TaggedTemplateExpression(node: TSESTree.TaggedTemplateExpression) {
        // t`…`, t(options)`…`, and the tag a const keeps from t(options)
        const tag = unwrapTag(node.tag);
        if (getImportedName(tag) === 't') check(node, tag, 't');
      },
    };
  },
});
