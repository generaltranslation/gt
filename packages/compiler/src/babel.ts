import path from 'node:path';
import type { BabelFile, PluginObj, PluginPass } from '@babel/core';
import traverse, { type NodePath } from '@babel/traverse';
import * as BabelTypes from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import { collectionPass } from './passes/collectionPass';
import { injectionPass } from './passes/injectionPass';
import { ScopeTracker } from './state/ScopeTracker';
import { initializeState } from './state/utils/initializeState';
import { injectTaggedTemplateHash } from './transform/injection/injectTaggedTemplateHash';
import { createPrecomputedMessageSupport } from './transform/injection/precomputedMessageSupport';
import { holdsSourceJsx, lowerJsx } from './transform/jsx-source/lowerJsx';
import { writeBack } from './transform/jsx-source/writeBack';
import { lowerGTTaggedTemplate } from './transform/lowering/lowerTaggedTemplates';
import {
  importsComponent,
  isCompiledByReactCompiler,
} from './utils/parsing/importsComponent';

/** Whether a file imports from a GT package, where its message tags come from. */
function importsGT(program: BabelTypes.Program): boolean {
  return program.body.some(
    (statement) =>
      statement.type === 'ImportDeclaration' &&
      isGTMessageImportSource(statement.source.value)
  );
}

/** Injects build-time `_hash` props on static `<T>` elements while leaving dynamic ones for runtime. */
function precomputeJsxComponents(
  program: NodePath<BabelTypes.Program>,
  filename: string | null | undefined
): void {
  try {
    const ast =
      program.parent.type === 'File'
        ? program.parent
        : BabelTypes.file(program.node);
    if (isCompiledByReactCompiler(ast)) return;

    const transformState = initializeState(
      {
        compileTimeHash: true,
        disableBuildChecks: true,
        logLevel: 'silent',
      },
      filename ?? ''
    );

    if (holdsSourceJsx(ast)) {
      const lowered = lowerJsx(ast);
      traverse(lowered.ast, collectionPass(transformState));
      if (!transformState.stringCollector.hasContent()) return;
      traverse(lowered.ast, injectionPass(transformState));
      writeBack(ast, lowered, []);
      return;
    }

    transformState.scopeTracker = new ScopeTracker();
    transformState.stringCollector.resetCounter();
    program.traverse(collectionPass(transformState));
    if (!transformState.stringCollector.hasContent()) return;
    transformState.scopeTracker = new ScopeTracker();
    transformState.stringCollector.resetCounter();
    program.traverse(injectionPass(transformState));
  } catch {
    // Pre-hashing is an optimization; leave the file unhashed rather than breaking a build.
  }
}

/**
 * Babel plugin that hashes each GT tagged template and static `<T>` component
 * when the app is built, as the bundler plugin does in a bundler build, so the
 * app does not hash them on its first render: t`Hi ${{ name }}` ->
 * t({ $_hash, $_tree }, { name }), msg`Hi ${{ name }}` ->
 * msg({ $_hash })`Hi ${{ name }}`, and `<T>Save</T>` -> `<T _hash="...">Save</T>`.
 * It is for a build that Babel compiles and no bundler plugin does, such as
 * Metro. A t template becomes a call only where the GT runtime its file
 * resolves reads such calls; elsewhere it keeps its template, with the hash.
 * That is decided when a file is compiled, so a bundler's transform cache has
 * to be cleared after the installed GT version changes. A template or `<T>` it
 * cannot read as written, like one whose branches are passed in or that holds
 * dynamic children, is left for the app to hash. List it before
 * `lowerTaggedTemplates`.
 */
export function precomputeMessages(): { name: string; visitor: object } {
  const readsPrecomputedMessages = createPrecomputedMessageSupport();
  return {
    name: '@generaltranslation/compiler/babel/precompute',
    visitor: {
      // In Program enter, as lowerTaggedTemplates rewrites there: listed first, this plugin sees JSX and templates before they are lowered.
      Program(program: NodePath<BabelTypes.Program>, { filename }: PluginPass) {
        if (importsComponent(program.node)) {
          precomputeJsxComponents(program, filename);
        }
        if (!importsGT(program.node)) return;
        // The compiler is versioned apart from the runtime, and an older t takes a precomputed call for its options.
        const precompute = () =>
          !!filename &&
          readsPrecomputedMessages(path.dirname(filename)) === true;
        program.traverse({
          TaggedTemplateExpression(template) {
            injectTaggedTemplateHash(template, undefined, precompute);
          },
        });
      },
    } satisfies PluginObj['visitor'],
  };
}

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
 * plugin compiles tagged templates, not the calls this plugin writes, and
 * has a `lowerTaggedTemplates` option that does this after it has.
 */
export function lowerTaggedTemplates(): { name: string; visitor: object } {
  return {
    name: '@generaltranslation/compiler/babel',
    visitor: {
      Program(program, state: PluginPass) {
        if (!importsGT(program.node)) return;
        const { file } = state as PluginPass & {
          file: BabelFile & { addHelper(name: string): BabelTypes.Expression };
        };
        const accessors: BabelTypes.Statement[] = [];
        program.traverse({
          TaggedTemplateExpression: {
            exit(template) {
              const accessor = lowerGTTaggedTemplate(template, (strings) =>
                BabelTypes.callExpression(
                  file.addHelper('taggedTemplateLiteral'),
                  strings
                )
              );
              if (accessor) accessors.push(accessor);
            },
          },
        });
        program.unshiftContainer('body', accessors);
      },
    },
  } satisfies PluginObj;
}
