import * as t from '@babel/types';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import { NonStaticMessageError } from './diagnostics.js';
import { getNumber, getPropertyKey, getStaticText } from './staticValues.js';

type OptionKey = keyof MessageTreeHashMetadata;

// The compiler appends its hash after the authored options, but the segment scan hashes the source.
export function sourceMsgOptions(
  args: t.CallExpression['arguments']
): t.CallExpression['arguments'] {
  const [options] = args;
  if (args.length !== 1 || !t.isObjectExpression(options)) return args;
  const last = options.properties.at(-1);
  if (
    !t.isObjectProperty(last) ||
    last.computed ||
    !t.isIdentifier(last.key, { name: '$_hash' }) ||
    !t.isStringLiteral(last.value) ||
    !/^[0-9a-f]{16}$/.test(last.value.value)
  )
    return args;
  return [{ ...options, properties: options.properties.slice(0, -1) }];
}

export function parseHashMetadata(
  args: t.CallExpression['arguments'] | undefined,
  tagged: t.Node
): MessageTreeHashMetadata {
  if (!args) return {};
  const [options] = args;
  if (args.length !== 1 || !t.isObjectExpression(options)) {
    throw new NonStaticMessageError(
      'the t() options are not a single object literal',
      options ?? tagged
    );
  }
  const metadata: MessageTreeHashMetadata = {};
  for (const property of options.properties) {
    const key = getPropertyKey(property);
    const value = (property as t.ObjectProperty).value;
    if (key === ('context' satisfies OptionKey)) {
      metadata.context = getStaticText(value, 'the context option');
    } else if (key === ('maxChars' satisfies OptionKey)) {
      const maxChars = getNumber(value);
      if (maxChars == null || !Number.isInteger(maxChars)) {
        throw new NonStaticMessageError(
          'the maxChars option is not an integer literal',
          value
        );
      }
      // The sign never changes the hash; store the limit like other entries.
      metadata.maxChars = Math.abs(maxChars);
    } else if (key === ('requiresReview' satisfies OptionKey)) {
      if (!t.isBooleanLiteral(value)) {
        throw new NonStaticMessageError(
          'the requiresReview option is not a boolean literal',
          value
        );
      }
      metadata.requiresReview = value.value;
    } else {
      throw new NonStaticMessageError(
        `the t() option "${key}" is not supported`,
        property
      );
    }
  }
  return metadata;
}
