import type { extractMessageTemplates } from '@generaltranslation/compiler/internal/messages';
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
  resolveVariable,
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
  bindings: GTBindings,
  extract: typeof extractMessageTemplates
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
    if (helper.unstable) {
      warnings.push({
        offset,
        whatHappened:
          'Skipped a message whose tag has multiple possible bindings',
        fix: 'Use a separate const tag for each configuration',
      });
      continue;
    }
    if (tagged) {
      // Only the configuration call carries options, never the hook that returned the tag.
      const args = helper.configured?.arguments as SvelteNode[] | undefined;
      const options = args
        ? `(${args.map(({ start, end }) => source.slice(start, end)).join(',')})`
        : '';
      const input =
        helper.name +
        options +
        source.slice((node.quasi as SvelteNode).start, end);
      try {
        const variants = extract(
          input,
          (local) => {
            const binding = resolveHelper(scope, local);
            if (binding?.placeholder || binding?.unstable) {
              throw new Error(
                createDiagnosticMessage({
                  whatHappened: `Cannot extract the stored placeholder "${local}"`,
                  fix: `Write the ${binding.name} helper inline in the template`,
                })
              );
            }
            return binding?.name;
          },
          (local) => resolveVariable(scope, local, source)
        );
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
