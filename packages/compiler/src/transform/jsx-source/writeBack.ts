import * as t from '@babel/types';
import { objectPropertyMatchesName } from '../../utils/parsing/getObjectPropertyFromObjectExpression';
import type { LoweredJsx } from './lowerJsx';

/**
 * Writes onto the file's own JSX what the passes wrote onto its lowered copy:
 * the `_hash` of each <T>.
 */
export function writeBack({ elements }: LoweredJsx): void {
  for (const [call, element] of elements) {
    if (!t.isJSXElement(element)) continue;
    const hash = injectedHash(call);
    if (hash === undefined) continue;
    element.openingElement.attributes.push(
      t.jsxAttribute(t.jsxIdentifier('_hash'), t.stringLiteral(hash))
    );
  }
}

/** The `_hash` the injection pass added to a call: unlike a prop the file wrote, it has no place in the source. */
function injectedHash(call: t.CallExpression): string | undefined {
  const props = call.arguments[1];
  if (!t.isObjectExpression(props)) return undefined;
  const injected = props.properties.find(
    (prop): prop is t.ObjectProperty =>
      t.isObjectProperty(prop) &&
      !prop.loc &&
      objectPropertyMatchesName(prop, '_hash')
  );
  return injected && t.isStringLiteral(injected.value)
    ? injected.value.value
    : undefined;
}
