import {
  identifier,
  type CallExpression,
  type OptionalCallExpression,
  type TaggedTemplateExpression,
} from '@babel/types';
import { extractMessageTemplates } from '@generaltranslation/compiler/internal/messages';
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import { hashSource } from 'generaltranslation/id';
import type { KnownValue } from './script/model.js';
import type { ExtractionLocation, VueExtractionContext } from './types.js';
import {
  addVueError,
  createInlineMetadata,
  unwrapExpression,
} from './utils.js';

export function processVueMessage(
  node: CallExpression | OptionalCallExpression | TaggedTemplateExpression,
  binding: Extract<KnownValue, { type: 'string' }>,
  location: ExtractionLocation | undefined,
  context: VueExtractionContext,
  resolveHelper: (local: string) => string | undefined,
  resolveVariable: Parameters<typeof extractMessageTemplates>[2]
): void {
  if (binding.kind === 'messages') return;
  if (node.type !== 'TaggedTemplateExpression') {
    const argument =
      node.arguments.length === 1
        ? unwrapExpression(node.arguments[0])
        : undefined;
    if (argument?.type === 'ObjectExpression') return;
    if (binding.kind !== 'msg') {
      addVueError(
        context,
        location,
        'Found legacy gt-vue t() call',
        'Write the message as a tagged template instead'
      );
      return;
    }
    const source =
      argument?.type === 'StringLiteral'
        ? argument.value
        : argument?.type === 'TemplateLiteral' &&
            argument.expressions.length === 0
          ? argument.quasis[0]?.value.cooked
          : undefined;
    if (source == null) {
      addVueError(
        context,
        location,
        'Found a non-literal gt-vue msg() call',
        'Pass a single string literal or use a tagged template'
      );
    } else if (source !== '') {
      context.results.push({
        dataFormat: 'MESSAGE_TREE',
        source,
        metadata: {
          ...createInlineMetadata(context, location),
          hash: hashSource({ source, dataFormat: 'MESSAGE_TREE' }),
        },
      });
    }
    return;
  }
  // A hook invocation is not a configuration call, and a configured alias carries its options from the declaration.
  const tag = identifier(binding.kind === 'msg' ? 'msg' : 't');
  try {
    const messages = extractMessageTemplates(
      {
        ...node,
        tag: binding.config ? { ...binding.config, callee: tag } : tag,
      },
      resolveHelper,
      resolveVariable
    );
    for (const { source, metadata, hash } of messages) {
      context.results.push({
        dataFormat: 'MESSAGE_TREE',
        source,
        metadata: {
          ...createInlineMetadata(context, location, metadata),
          hash,
        },
      });
    }
  } catch (error) {
    addVueError(
      context,
      location,
      'Could not extract a static gt-vue message',
      'Use static tag metadata and supported message helpers',
      formatDiagnosticErrorDetails(error)
    );
  }
}
