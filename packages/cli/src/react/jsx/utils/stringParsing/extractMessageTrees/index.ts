import traverseModule, { type Binding } from '@babel/traverse';
import * as t from '@babel/types';
import {
  isGTMessageHelperName,
  isGTMessageImportSource,
} from 'generaltranslation/internal';
import { warnUnfollowedMessageImportSync } from '../../../../../console/index.js';
import {
  isGTImportSource,
  Libraries,
  type GTLibrary,
} from '../../../../../types/libraries.js';
import {
  DERIVE_FUNCTION,
  INLINE_TRANSLATION_HOOK,
  INLINE_TRANSLATION_HOOK_ASYNC,
  MSG_REGISTRATION_FUNCTION,
  T_REGISTRATION_FUNCTION,
} from '../../constants.js';
import { loadTypeScript } from '../../typeChecker.js';
import type { ParsingConfig, ParsingOutput } from '../types.js';
import { formatLocation } from './diagnostics.js';
import { resolveVueHelper, type HelperFollower } from './followHelpers.js';
import {
  processFollowedParameters,
  processHookReference,
  processTagBinding,
} from './followTags.js';
import { getImportedName } from './imports.js';
import { isDeriveCall } from '../derivation/isDeriveCall.js';

// Handle CommonJS/ESM interop
const traverse = traverseModule.default || traverseModule;

function isMessageModifier(name: string): boolean {
  return (
    isGTMessageHelperName(name) &&
    name !== T_REGISTRATION_FUNCTION &&
    name !== MSG_REGISTRATION_FUNCTION &&
    name !== INLINE_TRANSLATION_HOOK &&
    name !== INLINE_TRANSLATION_HOOK_ASYNC
  );
}

function onlyJsxReferences(binding: Binding): boolean {
  return binding.referencePaths.every((ref) => {
    if (ref.parentPath?.isJSXMemberExpression()) return true;
    const callee = ref.parentPath?.isMemberExpression() ? ref.parentPath : ref;
    const call = callee.parentPath;
    if (
      !call?.isCallExpression() ||
      call.node.callee !== callee.node ||
      !isDeriveCall({ expr: call.node, tPath: call })
    )
      return false;
    const container = call.parentPath;
    return (
      container.isJSXExpressionContainer() &&
      container.parentPath.isJSXAttribute() &&
      t.isJSXIdentifier(container.parentPath.node.name, { name: 'context' })
    );
  });
}

/**
 * Extracts tagged-template messages written with the `t`, `msg`,
 * `useGT()`, and `getGT()` APIs as message tree updates
 * (`dataFormat: 'MESSAGE_TREE'`).
 *
 * Supports t`...`, t({ ...options })`...`, the same forms on `msg` plus
 * msg('literal'), and the same forms on a
 * `const t = useGT()` / `const t = await getGT()` result, including const
 * aliases (`const tr = t`) and configured tags (`const save = t({ ... })`).
 * A useGT() or getGT() tag is also followed into the functions it is passed
 * to, in this file or an imported one.
 * Messages that are not statically analyzable are skipped with a warning, and
 * so are uses of a tag that cannot be followed.
 */
export async function extractMessageTrees(
  ast: t.File,
  pkgs: readonly GTLibrary[],
  config: ParsingConfig,
  output: ParsingOutput,
  follower: HelperFollower
): Promise<void> {
  const isExtractedSource = (source: string) =>
    isGTMessageImportSource(source) && isGTImportSource(source, pkgs);
  // Only messages from an imported tag read types, so only those files load
  // TypeScript.
  if (
    ast.program.body.some(
      (node) =>
        t.isImportDeclaration(node) && isExtractedSource(node.source.value)
    )
  ) {
    await loadTypeScript(config.file);
  }
  const warnUnfollowed = (source: string, node: t.Node) =>
    output.warnings.add(
      warnUnfollowedMessageImportSync(config.file, source, formatLocation(node))
    );
  traverse(ast, {
    // require('gt-react') and import('gt-react')
    CallExpression(path) {
      const { callee, arguments: args } = path.node;
      const isLoader =
        t.isImport(callee) ||
        (t.isIdentifier(callee, { name: 'require' }) &&
          !path.scope.hasBinding('require'));
      const [source] = args;
      if (!isLoader || !t.isStringLiteral(source)) return;
      if (!isExtractedSource(source.value)) return;
      if (
        t.isIdentifier(callee) &&
        args.length === 1 &&
        t.isVariableDeclarator(path.parent) &&
        t.isIdentifier(path.parent.id)
      ) {
        const binding = path.scope.getBinding(path.parent.id.name);
        if (
          binding?.constant &&
          binding.referenced &&
          onlyJsxReferences(binding)
        )
          return;
      }
      // const { T } = require('gt-react'), or await import('gt-react'), takes
      // no message helper.
      const parent = t.isAwaitExpression(path.parent)
        ? path.parentPath.parent
        : path.parent;
      if (
        t.isVariableDeclarator(parent) &&
        t.isObjectPattern(parent.id) &&
        parent.id.properties.every((property) => {
          if (
            !t.isObjectProperty(property) ||
            property.computed ||
            !t.isIdentifier(property.key)
          )
            return false;
          if (!isGTMessageHelperName(property.key.name)) return true;
          if (
            property.key.name !== DERIVE_FUNCTION ||
            !t.isIdentifier(property.value)
          )
            return false;
          const binding = path.scope.getBinding(property.value.name);
          return !!binding?.referenced && onlyJsxReferences(binding);
        })
      ) {
        return;
      }
      warnUnfollowed(source.value, path.node);
    },
    // export { t } from 'gt-react' and export * from 'gt-react'
    'ExportNamedDeclaration|ExportAllDeclaration'(path) {
      const node = path.node as
        | t.ExportNamedDeclaration
        | t.ExportAllDeclaration;
      if (!node.source || !isExtractedSource(node.source.value)) return;
      // Vue formatter re-exports are resolved at the call, but a re-exported tag still hides its uses.
      const noUntrackedHelper =
        node.exportKind === 'type' ||
        (t.isExportNamedDeclaration(node) &&
          node.specifiers.every(
            (specifier) =>
              t.isExportSpecifier(specifier) &&
              (specifier.exportKind === 'type' ||
                !isGTMessageHelperName(specifier.local.name) ||
                (node.source?.value === Libraries.GT_VUE &&
                  isMessageModifier(specifier.local.name)))
          ));
      if (!noUntrackedHelper) warnUnfollowed(node.source.value, node);
    },
    ImportDeclaration(path) {
      const source = path.node.source.value;
      if (!isExtractedSource(source)) return;
      const tagConfig: ParsingConfig =
        source === Libraries.GT_VUE || source === 'gt-vue/spa'
          ? {
              ...config,
              vue: {
                resolveHelper: (from, name) =>
                  resolveVueHelper(config.file, from, name, follower),
                variables: new WeakMap(),
              },
            }
          : config;
      for (const specifier of path.node.specifiers) {
        if (
          t.isImportNamespaceSpecifier(specifier) &&
          path.node.importKind !== 'type'
        ) {
          const binding = path.scope.getBinding(specifier.local.name);
          if (
            binding &&
            source === Libraries.GT_I18N &&
            pkgs.includes(Libraries.GT_VUE) &&
            binding.referencePaths.every(
              ({ parent }) =>
                t.isMemberExpression(parent) &&
                !parent.computed &&
                t.isIdentifier(parent.property) &&
                isMessageModifier(parent.property.name)
            )
          )
            continue;
          if (binding && !onlyJsxReferences(binding)) {
            warnUnfollowed(source, specifier);
          }
          continue;
        }
        if (!t.isImportSpecifier(specifier)) continue;
        const importedName = getImportedName(specifier);
        const binding = path.scope.getBinding(specifier.local.name);
        if (!binding) continue;
        if (
          importedName === T_REGISTRATION_FUNCTION ||
          importedName === MSG_REGISTRATION_FUNCTION
        ) {
          processTagBinding(binding, undefined, {
            config: tagConfig,
            output,
            isMsg: importedName === MSG_REGISTRATION_FUNCTION,
          });
        } else if (
          importedName === INLINE_TRANSLATION_HOOK ||
          importedName === INLINE_TRANSLATION_HOOK_ASYNC
        ) {
          for (const ref of binding.referencePaths) {
            processHookReference(ref, tagConfig, output, follower);
          }
        }
      }
    },
  });
  await processFollowedParameters(config, output, follower);
}
