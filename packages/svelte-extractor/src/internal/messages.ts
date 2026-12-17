import { extractMessageTemplates } from '@generaltranslation/compiler/internal/messages';
import { hashSource } from 'generaltranslation/id';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import type { GTBindings } from './imports.js';
import {
  literalMessage,
  messageSites,
  resolveHelper,
  resolveTag,
} from './messageScopes.js';
import type {
  StringSite,
  SvelteExtractionError,
  SvelteNode,
  SvelteRoot,
} from './types.js';

type Message = Pick<StringSite, 'source' | 'metadata' | 'hash'> & {
  offset: number;
  end: number;
};

export type MessageProblem = Omit<SvelteExtractionError, 'location'> & {
  offset: number;
};

export function collectMessages(
  source: string,
  root: SvelteRoot,
  bindings: GTBindings
) {
  const messages: Message[] = [];
  const problems: MessageProblem[] = [];
  const warnings: MessageProblem[] = [];
  for (const { node, scope } of messageSites(root, bindings.messageImports)) {
    const tagged = node.type === 'TaggedTemplateExpression';
    const tag = (tagged ? node.tag : node.callee) as SvelteNode;
    const helper = resolveTag(scope, tag);
    if (helper?.name !== 't' && helper?.name !== 'msg') continue;
    const { start: offset, end } = node;
    if (tagged) {
      const { configured } = helper;
      // A tag configured in a separate declaration needs that call's options at its use site.
      const input =
        configured && configured !== tag
          ? source.slice(configured.start, configured.end) +
            source.slice((node.quasi as SvelteNode).start, end)
          : source.slice(offset, end);
      try {
        const variants = extractMessageTemplates(input, (local) => {
          const binding = resolveHelper(scope, local);
          if (binding?.placeholder) {
            throw new Error(
              createDiagnosticMessage({
                whatHappened: `Cannot extract the stored placeholder "${local}"`,
                fix: `Write the ${binding.name} helper inline in the template`,
              })
            );
          }
          return binding?.name;
        });
        for (const variant of variants)
          messages.push({ ...variant, offset, end });
      } catch (error) {
        problems.push({
          offset,
          whatHappened: createDiagnosticMessage({
            whatHappened: 'Could not extract the message',
            fix: 'Use literal tag options and statically analyzable message helpers',
            details: formatDiagnosticErrorDetails(error),
          }),
        });
      }
      continue;
    }

    const args = node.arguments as SvelteNode[];
    const [arg] = args;
    if (args.length === 1 && arg?.type === 'ObjectExpression') continue;
    if (helper.name === 'msg') {
      const text = literalMessage(args);
      if (text !== undefined) {
        if (text)
          messages.push({
            offset,
            end,
            source: text,
            metadata: {},
            hash: hashSource({ source: text, dataFormat: 'MESSAGE_TREE' }),
          });
        continue;
      }
      warnings.push({
        offset,
        whatHappened: 'Skipped a msg() call without a single string literal',
        fix: "Pass a string literal, as in msg('Save'), or use a tagged msg template",
      });
    } else {
      warnings.push({
        offset,
        whatHappened:
          'Skipped a call of a translation function without a tagged template',
        fix: 'Write the message as a tagged template, as in t`Hello, ${{ name }}!`',
      });
    }
  }
  return { messages, problems, warnings };
}
