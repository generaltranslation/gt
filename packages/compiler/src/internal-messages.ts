import { parseExpression } from '@babel/parser';
import * as t from '@babel/types';
import type { MessageTree } from '@generaltranslation/icu';
import { templateToMessage } from '@generaltranslation/icu/internal';
import {
  hashSource,
  type MessageTreeHashMetadata,
} from 'generaltranslation/id';
import {
  getStaticText,
  readMessageTemplate,
  unwrapTypeScript,
} from './transform/injection/injectTaggedTemplateHash';

import {
  hashMessageVariants,
  MAX_MESSAGE_VARIANTS,
} from 'generaltranslation/internal';

function deriveValues(node: t.Node, values: Set<string>): void {
  const value = unwrapTypeScript(node);
  if (t.isConditionalExpression(value)) {
    deriveValues(value.consequent, values);
    deriveValues(value.alternate, values);
  } else {
    values.add(getStaticText(value));
  }
}

function parseInput(input: string) {
  return parseExpression(input, {
    sourceType: 'module',
    plugins: ['typescript'],
  });
}

/** A variable resolver returns its stored object, null for an unsafe object, or undefined for an ordinary value. */
export function extractMessageTemplates(
  input: string | t.TaggedTemplateExpression,
  resolveHelper: (local: string) => string | undefined,
  resolveVariable?: (
    local: string
  ) => string | t.ObjectExpression | null | undefined
): Array<{
  source: MessageTree;
  metadata: MessageTreeHashMetadata & { staticId?: string };
  hash: string;
}> {
  const node = typeof input === 'string' ? parseInput(input) : input;
  if (!t.isTaggedTemplateExpression(node)) {
    throw new Error('Expected a tagged template');
  }

  const choices: { strings: string[]; values: Set<string> }[] = [];
  let usesDerive = false;
  let count = 1;
  const { metadata, fragment } = readMessageTemplate(node, {
    resolveHelper,
    resolveVariable(local) {
      const object = resolveVariable?.(local);
      return typeof object === 'string' ? parseInput(object) : object;
    },
    derive(argument) {
      usesDerive = true;
      const values = new Set<string>();
      deriveValues(argument, values);
      count *= values.size;
      if (count > MAX_MESSAGE_VARIANTS) {
        throw new Error(
          `Too many derive() variants (limit ${MAX_MESSAGE_VARIANTS})`
        );
      }
      const strings: string[] = [];
      if (values.size === 1) strings.push(...values);
      else choices.push({ strings, values });
      return { kind: 'fragment', strings, holes: [] };
    },
  });

  const sources = new Map<string, MessageTree>();
  function expand(index: number): void {
    const choice = choices[index];
    if (choice) {
      // Fill the derived fragments in place; each build produces a fresh tree.
      for (const value of choice.values) {
        choice.strings[0] = value;
        expand(index + 1);
      }
      return;
    }
    const { tree } = templateToMessage(fragment.strings, fragment.holes);
    const hash = hashSource({
      source: tree,
      dataFormat: 'MESSAGE_TREE',
      ...metadata,
    });
    sources.set(hash, tree);
  }
  expand(0);
  const linked = usesDerive
    ? {
        ...metadata,
        staticId: hashMessageVariants([...sources.keys()]),
      }
    : metadata;
  return Array.from(sources, ([hash, source]) => ({
    source,
    metadata: { ...linked },
    hash,
  }));
}
