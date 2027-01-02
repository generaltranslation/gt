import * as t from '@babel/types';
import type { NodePath } from '@babel/traverse';
import {
  getPluralBranchKey,
  isAcceptedPluralForm,
} from 'generaltranslation/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  PLURAL_CONTROL_PROPS,
  SELECT_CONTROL_PROPS,
  GT_COMPONENT_TYPES,
} from '../../../utils/constants/gt/constants';
import { isPluralComponent } from '../../../utils/constants/gt/helpers';

const createOtherPropError = (component: string) =>
  createDiagnosticMessage({
    whatHappened: `<${component}> has no other prop`,
    fix: 'Write the fallback as its children',
  });

const createInvalidExactPluralPropWarning = (prop: string, name: string) =>
  createDiagnosticMessage({
    whatHappened: `Ignored the ${prop} prop of <${name}>`,
    why: 'it is not an exact number',
    fix: 'Write the number without a leading zero or an exponent, as in _0 or _1000',
  });

const REMOVED_PLURAL_PROP_FIXES: ReadonlyMap<string, string> = new Map([
  ['singular', 'Write it as the one prop'],
  ['dual', 'Write it as the two prop'],
  ['plural', 'Write it as the children'],
]);

const createUnknownPluralPropWarning = (prop: string, name: string) =>
  createDiagnosticMessage({
    whatHappened: `Ignored the ${prop} prop of <${name}>`,
    why: 'it is not a plural category or an exact number',
    fix:
      REMOVED_PLURAL_PROP_FIXES.get(prop) ??
      'Write a plural category such as one, or an exact number such as _0',
  });

/**
 * Given an object expression path, get branch component argument paths,
 * each with the key its branch is stored under: the children are the `other`
 * branch. `warn` is called for a property that is ignored, and `fail` for an
 * `other` prop.
 */
export function getBranchComponentParameters(
  parametersPath: NodePath<t.ObjectExpression>,
  canonicalName: string,
  warn: (diagnostic: string, node: t.Node) => void = () => {},
  fail: (diagnostic: string, node: t.Node) => void = () => {}
): [string, NodePath<t.Expression>][] {
  // Get the args
  return parametersPath
    .get('properties')
    .map((propertyPath) => {
      // filter out non expression values
      if (!propertyPath.isObjectProperty()) {
        return null;
      }
      const property = propertyPath.node;

      const valuePath = propertyPath.get('value');
      if (!valuePath.isExpression()) {
        return null;
      }

      // get property name
      let propertyName: string;
      if (t.isStringLiteral(property.key)) {
        propertyName = property.key.value;
      } else if (t.isIdentifier(property.key)) {
        propertyName = property.key.name;
      } else {
        return null;
      }

      // The children are the fallback
      if (propertyName === 'children') {
        return ['other', valuePath as NodePath<t.Expression>];
      }
      if (propertyName === 'other') {
        fail(createOtherPropError(canonicalName), property);
        return null;
      }

      // Filter out data-* attributes for Select components
      if (
        canonicalName === GT_COMPONENT_TYPES.Select &&
        propertyName.startsWith('data-')
      ) {
        return null;
      }

      // Filter by branch component type
      if (
        canonicalName === GT_COMPONENT_TYPES.Select &&
        SELECT_CONTROL_PROPS.has(propertyName)
      ) {
        return null;
      } else if (
        isPluralComponent(canonicalName) &&
        !isAcceptedPluralForm(propertyName)
      ) {
        // `_01` looks like an exact number but is not a branch.
        if (/^_\d/.test(propertyName)) {
          warn(
            createInvalidExactPluralPropWarning(propertyName, canonicalName),
            property
          );
        } else if (
          !PLURAL_CONTROL_PROPS.has(propertyName) &&
          !propertyName.startsWith('data-')
        ) {
          warn(
            createUnknownPluralPropWarning(propertyName, canonicalName),
            property
          );
        }
        return null;
      }

      return [
        isPluralComponent(canonicalName)
          ? getPluralBranchKey(propertyName)
          : propertyName,
        valuePath as NodePath<t.Expression>,
      ];
    })
    .filter((arg) => arg !== null) as [string, NodePath<t.Expression>][];
}
