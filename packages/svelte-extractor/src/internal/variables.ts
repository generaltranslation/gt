import type { GTBindings } from './imports.js';
import { resolveComponent } from './imports.js';
import {
  findAttribute,
  type TextEdit,
  type TranslationProblem,
} from './translation.js';
import type { SvelteElementNode, SvelteNode } from './types.js';

/** Variable components that format a value, which gt-react passes as children. */
const VALUE_VARIABLES = new Set([
  'Num',
  'Currency',
  'DateTime',
  'RelativeTime',
]);

/** How to rewrite the variable components of a Svelte component. */
export type VariablePlan = {
  /**
   * Edits that turn `<Num>{count}</Num>` into `<Num value={count}></Num>`:
   * a component cannot read a value out of its children snippet.
   */
  edits: TextEdit[];
  problems: TranslationProblem[];
};

/**
 * Plans the rewrite of every gt-svelte variable component in a fragment,
 * inside and outside `<T>`, and reports children that would be ignored.
 */
export function planVariables(
  source: string,
  fragment: unknown,
  bindings: GTBindings
): VariablePlan {
  const plan: VariablePlan = { edits: [], problems: [] };
  visitVariableComponents(fragment, bindings, source, plan);
  plan.edits.sort((a, b) => a.start - b.start);
  return plan;
}

function planVariable(
  source: string,
  node: SvelteElementNode,
  plan: VariablePlan,
  isCount: boolean
): void {
  const children = node.fragment.nodes.filter(
    (child) =>
      child.type !== 'Comment' &&
      !(child.type === 'Text' && !(child.data as string).trim())
  );
  if (isCount) {
    if (node.attributes.length || children.length) {
      plan.problems.push({
        offset: node.start,
        whatHappened: 'Found props or children on a gt-svelte <N> component',
        fix: 'Use <N /> without props or children inside a <Plural> or <Ordinal>',
      });
    }
    return;
  }
  const [child] = children;
  if (child === undefined) return;
  const valueAttribute = findAttribute(node, 'value');
  if (valueAttribute) {
    plan.problems.push({
      offset: valueAttribute.start,
      whatHappened: `<${node.name}> has both a "value" prop and children, so the children would be ignored`,
      fix: 'Remove the "value" prop or the children',
    });
    return;
  }
  if (children.length > 1 || child.type !== 'ExpressionTag') {
    plan.problems.push({
      offset: child.start,
      whatHappened: `The children of <${node.name}> must be a single {expression}, which becomes its value`,
      fix: `Write <${node.name}>{value}</${node.name}> or <${node.name} value={value} />`,
    });
    return;
  }
  const nodes = node.fragment.nodes;
  const firstNode = nodes[0];
  const lastNode = nodes.at(-1);
  if (!firstNode || !lastNode) return;
  // The fragment starts right after the `>` that closes the opening tag.
  const openingTagEnd = firstNode.start - 1;
  plan.edits.push({
    start: openingTagEnd,
    end: lastNode.end,
    text: ` value={${source.slice(child.start + 1, child.end - 1)}}>`,
  });
}

function visitVariableComponents(
  value: unknown,
  bindings: GTBindings,
  source: string,
  plan: VariablePlan
): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      visitVariableComponents(item, bindings, source, plan);
    }
    return;
  }
  const node = value as SvelteNode;
  if (node.type === 'Component') {
    const kind = resolveComponent(bindings, node.name as string);
    if (kind && (kind === 'N' || VALUE_VARIABLES.has(kind))) {
      planVariable(source, node as SvelteElementNode, plan, kind === 'N');
    }
  }
  for (const key in node) {
    if (key === 'metadata' || key === 'loc' || key === 'name_loc') continue;
    const child = node[key];
    if (child && typeof child === 'object') {
      visitVariableComponents(child, bindings, source, plan);
    }
  }
}
