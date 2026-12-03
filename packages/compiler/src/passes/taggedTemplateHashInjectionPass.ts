import * as parser from '@babel/parser';
import { TraverseOptions } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTMessageImportSource } from 'generaltranslation/internal';
import { TransformState } from '../state/types';
import { injectTaggedTemplateHash } from '../transform/injection/injectTaggedTemplateHash';
import { lowerGTTaggedTemplate } from '../transform/lowering/lowerTaggedTemplates';
import type { MessageTree } from '@generaltranslation/icu';
import {
  keepUnsplit,
  recordChunkHash,
  recordRuntimeReader,
} from '../transform/chunk-translations/chunkTranslationsModule';

// What Babel's `taggedTemplateLiteral` helper does, which a file read outside Babel cannot ask for.
const FREEZE_SOURCE = `function freeze(strings, raw) {
  return Object.freeze(
    Object.defineProperties(strings, {
      raw: { value: Object.freeze(raw || strings.slice(0)) },
    })
  );
}`;

/**
 * Tagged template hash injection pass — injects `$_hash` into statically
 * analyzable tagged templates (t`...`). Each template is hashed and rewritten
 * in the same visit, so this pass needs no collection counters. With
 * `precomputeMessages`, a static t template is replaced by a call that
 * passes its precomputed message. `findPrecompute` decides that where the
 * option is left out: it is asked once, at the file's first static t
 * template, since every file that imports a GT entry runs this pass.
 *
 * With `lowerTaggedTemplates`, a template that still has values when the
 * pass leaves it becomes a call (see lowerGTTaggedTemplate). That happens on
 * the way out of a template, after its hash is injected on the way in, which
 * reads the templates inside it.
 */
export function taggedTemplateHashInjectionPass(
  state: TransformState,
  findPrecompute?: () => boolean
): TraverseOptions {
  // A build with chunk translations splits t templates by chunk; m() renders
  // a msg away from its call site, so its translation stays unsplit
  const onHash = state.settings.chunkTranslations
    ? (hash: string, isMsg: boolean, tree: MessageTree) => {
        if (!isMsg) return recordChunkHash(hash, state, tree);
        keepUnsplit(hash, state);
        return hash;
      }
    : undefined;
  // A build with hash minification keeps what a template hashed at runtime can read
  const onRuntimeTree = state.settings.chunkTranslations?.runtimeReaders
    ? (tree: MessageTree | undefined) => recordRuntimeReader(tree, state)
    : undefined;
  let found: boolean | undefined;
  const precompute = findPrecompute
    ? () => (found ??= findPrecompute())
    : () => state.settings.precomputeMessages;
  const accessors: t.Statement[] = [];
  let freeze: t.Identifier | undefined;
  return {
    TaggedTemplateExpression: {
      enter(path) {
        if (
          state.settings.compileTimeHash &&
          injectTaggedTemplateHash(path, onHash, precompute, onRuntimeTree)
        ) {
          state.statistics.taggedTemplateHashInjectionsCount += 1;
        }
      },
      exit(path) {
        if (!state.settings.lowerTaggedTemplates) return;
        const accessor = lowerGTTaggedTemplate(path, (strings) =>
          t.callExpression(
            t.cloneNode(
              (freeze ??= path.scope
                .getProgramParent()
                .generateUidIdentifier('freeze'))
            ),
            strings
          )
        );
        if (accessor) accessors.push(accessor);
      },
    },
    Program: {
      exit(program) {
        if (!freeze) return;
        const [helper] = parser.parse(FREEZE_SOURCE).program.body;
        (helper as t.FunctionDeclaration).id = freeze;
        // Cloned without the positions of its own source, which the printer would keep to.
        program.unshiftContainer('body', [
          t.cloneNode(helper, true, true),
          ...accessors,
        ]);
        state.statistics.loweredTaggedTemplatesCount = accessors.length;
      },
    },
  };
}

/** Whether a file imports a message helper source, so the pass can be skipped. */
export function importsMessageSource(ast: t.File): boolean {
  return ast.program.body.some(
    (statement) =>
      t.isImportDeclaration(statement) &&
      isGTMessageImportSource(statement.source.value)
  );
}
