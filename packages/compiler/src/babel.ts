import type { BabelFile, PluginObj, PluginPass } from '@babel/core';
import type { Binding, NodePath, Scope } from '@babel/traverse';
import type * as BabelTypes from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';

/**
 * Babel plugin that rewrites each GT tagged template with values into a call,
 * so React Compiler, which skips a function with such a template, compiles it:
 * t`Hi ${{ name }}` -> t(_templateObject(), { name }). `_templateObject()`
 * returns the same frozen strings array, with `.raw`, on every call, as the
 * template would. List it in `plugins` before React Compiler's plugin or a
 * preset that adds it, as it rewrites in `Program` enter, where React
 * Compiler compiles.
 *
 * A tag is rewritten when it is imported from a GT package, initialized from a
 * call to one (`const t = useGT()`, `const t = await getGT()`), or a parameter
 * that a call in the same file passes such a tag.
 *
 * React Compiler memoizes a rewritten call by its arguments, as it already
 * memoizes a template without values, so a component whose locale changes in
 * place takes `t` from `useGT()`, which changes with the locale, not from an
 * import. It is for a build without GT's bundler plugin, such as Metro: that
 * plugin compiles tagged templates, not the calls this plugin writes.
 */
export function lowerTaggedTemplates({
  types: t,
}: {
  types: typeof BabelTypes;
}): { name: string; visitor: object } {
  function isGTValue(
    node: BabelTypes.Node,
    scope: Scope,
    seen: Set<Binding>
  ): boolean {
    if (t.isAwaitExpression(node)) return isGTValue(node.argument, scope, seen);
    if (t.isCallExpression(node)) return isGTValue(node.callee, scope, seen);
    if (!t.isIdentifier(node)) return false;
    const binding = scope.getBinding(node.name);
    if (!binding || seen.has(binding)) return false;
    seen.add(binding);
    const { path } = binding;
    if (path.isImportSpecifier()) {
      return isGTMessageImportSource(
        (path.parent as BabelTypes.ImportDeclaration).source.value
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
    const index = fn.node.params.indexOf(
      param.path.node as BabelTypes.Identifier
    );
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

  return {
    name: '@generaltranslation/compiler/babel',
    visitor: {
      Program(program, state: PluginPass) {
        const importsGT = program.node.body.some(
          (statement) =>
            t.isImportDeclaration(statement) &&
            isGTMessageImportSource(statement.source.value)
        );
        if (!importsGT) return;
        const { file } = state as PluginPass & {
          file: BabelFile & { addHelper(name: string): BabelTypes.Expression };
        };
        const accessors: typeof program.node.body = [];
        program.traverse({
          TaggedTemplateExpression: {
            exit(path: NodePath<BabelTypes.TaggedTemplateExpression>) {
              const { tag, quasi, typeParameters } = path.node;
              if (
                quasi.expressions.length === 0 ||
                !isGTValue(tag, path.scope, new Set())
              ) {
                return;
              }
              const strings = quasi.quasis.map(({ value }) =>
                value.cooked == null
                  ? path.scope.buildUndefinedNode()
                  : t.stringLiteral(value.cooked)
              );
              const raws = quasi.quasis.map(({ value }) =>
                t.stringLiteral(value.raw)
              );
              const helperArgs = quasi.quasis.every(
                ({ value }) => value.raw === value.cooked
              )
                ? [t.arrayExpression(strings)]
                : [t.arrayExpression(strings), t.arrayExpression(raws)];
              const id = program.scope.generateUidIdentifier('templateObject');
              const data = t.identifier('data');
              // A function declaration, unlike a variable, can be called before the module body runs.
              accessors.push(
                t.functionDeclaration(
                  id,
                  [],
                  t.blockStatement([
                    t.variableDeclaration('const', [
                      t.variableDeclarator(
                        data,
                        t.callExpression(
                          file.addHelper('taggedTemplateLiteral'),
                          helperArgs
                        )
                      ),
                    ]),
                    t.expressionStatement(
                      t.assignmentExpression(
                        '=',
                        t.cloneNode(id),
                        t.functionExpression(
                          null,
                          [],
                          t.blockStatement([
                            t.returnStatement(t.cloneNode(data)),
                          ])
                        )
                      )
                    ),
                    t.returnStatement(t.cloneNode(data)),
                  ])
                )
              );
              const call = t.callExpression(tag, [
                t.callExpression(t.cloneNode(id), []),
                ...(quasi.expressions as BabelTypes.Expression[]),
              ]);
              if (t.isTSTypeParameterInstantiation(typeParameters)) {
                call.typeParameters = typeParameters;
              }
              path.replaceWith(call);
            },
          },
        });
        program.unshiftContainer('body', accessors);
      },
    },
  } satisfies PluginObj;
}
