import type { Binding, NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';

/**
 * Whether a tag is a GT one: imported from a GT package, initialized from a
 * call to one (`const t = useGT()`, `const t = await getGT()`), or a
 * parameter that a call in the same file passes such a tag.
 */
function isGTValue(node: t.Node, scope: Scope, seen: Set<Binding>): boolean {
  if (t.isAwaitExpression(node)) return isGTValue(node.argument, scope, seen);
  if (t.isCallExpression(node)) return isGTValue(node.callee, scope, seen);
  if (!t.isIdentifier(node)) return false;
  const binding = scope.getBinding(node.name);
  if (!binding || seen.has(binding)) return false;
  seen.add(binding);
  const { path } = binding;
  if (path.isImportSpecifier()) {
    return isGTMessageImportSource(
      (path.parent as t.ImportDeclaration).source.value
    );
  }
  if (path.isVariableDeclarator()) {
    const { init } = path.node;
    return binding.constant && !!init && isGTValue(init, path.scope, seen);
  }
  return binding.kind === 'param' && isPassedGTValue(binding, seen);
}

/** Whether a call in the file passes a GT tag to this parameter. */
function isPassedGTValue(param: Binding, seen: Set<Binding>): boolean {
  const fn = param.path.parentPath;
  if (!fn?.isFunction()) return false;
  const index = fn.node.params.indexOf(param.path.node as t.Identifier);
  const id = fn.isFunctionDeclaration()
    ? fn.node.id
    : fn.parentPath.isVariableDeclarator()
      ? fn.parentPath.node.id
      : undefined;
  if (index < 0 || !t.isIdentifier(id)) return false;
  const callee = fn.parentPath.scope.getBinding(id.name);
  return !!callee?.referencePaths.some((reference) => {
    const call = reference.parentPath;
    if (!call?.isCallExpression() || call.node.callee !== reference.node) {
      return false;
    }
    const arg = call.node.arguments[index];
    return !!arg && isGTValue(arg, call.scope, seen);
  });
}

/** Writes the call that freezes a strings array, given the strings and, where they differ, the raw strings. */
export type FreezeStrings = (strings: t.ArrayExpression[]) => t.Expression;

/**
 * Rewrites a GT tagged template with values into a call, so React Compiler,
 * which skips a function with such a template, compiles it:
 * t`Hi ${{ name }}` -> t(_templateObject(), { name }). `_templateObject()`
 * returns the same frozen strings array, with `.raw`, on every call, as the
 * template would. Returns the declaration of `_templateObject`, for the
 * caller to add to the program, or undefined for a template it leaves.
 */
export function lowerGTTaggedTemplate(
  path: NodePath<t.TaggedTemplateExpression>,
  freeze: FreezeStrings
): t.FunctionDeclaration | undefined {
  const { tag, quasi, typeParameters } = path.node;
  if (
    quasi.expressions.length === 0 ||
    !isGTValue(tag, path.scope, new Set())
  ) {
    return undefined;
  }
  const strings = quasi.quasis.map(({ value }) =>
    value.cooked == null
      ? path.scope.buildUndefinedNode()
      : t.stringLiteral(value.cooked)
  );
  const raws = quasi.quasis.map(({ value }) => t.stringLiteral(value.raw));
  const frozen = freeze(
    quasi.quasis.every(({ value }) => value.raw === value.cooked)
      ? [t.arrayExpression(strings)]
      : [t.arrayExpression(strings), t.arrayExpression(raws)]
  );
  const id = path.scope
    .getProgramParent()
    .generateUidIdentifier('templateObject');
  const data = t.identifier('data');
  const call = t.callExpression(tag, [
    t.callExpression(t.cloneNode(id), []),
    ...(quasi.expressions as t.Expression[]),
  ]);
  if (t.isTSTypeParameterInstantiation(typeParameters)) {
    call.typeParameters = typeParameters;
  }
  path.replaceWith(call);
  // A function declaration, unlike a variable, can be called before the module body runs.
  return t.functionDeclaration(
    id,
    [],
    t.blockStatement([
      t.variableDeclaration('const', [t.variableDeclarator(data, frozen)]),
      t.expressionStatement(
        t.assignmentExpression(
          '=',
          t.cloneNode(id),
          t.functionExpression(
            null,
            [],
            t.blockStatement([t.returnStatement(t.cloneNode(data))])
          )
        )
      ),
      t.returnStatement(t.cloneNode(data)),
    ])
  );
}
