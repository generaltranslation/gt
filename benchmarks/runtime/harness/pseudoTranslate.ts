import {
  defaultTreeAdapter as tree,
  parse,
  type DefaultTreeAdapterMap,
} from 'parse5';

/** Text that starts each translated message, so output can be checked for translations. */
export const translationMarker = '‹fr›';

export type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json };

type Marked = { value: Json; marked: boolean };

const branchKinds = new Set(['select', 'plural', 'selectordinal']);

/**
 * Marks the first text of message content: text, a `<T>` element (children
 * under `c`), or a list of text, elements and placeholders (arrays).
 */
function markContent(content: Json): Marked {
  if (typeof content === 'string') {
    return { value: `${translationMarker}${content}`, marked: true };
  }
  if (Array.isArray(content)) {
    let marked = false;
    const value = content.map((child) => {
      if (marked) return child;
      const result = Array.isArray(child)
        ? markPlaceholder(child)
        : markContent(child);
      marked = result.marked;
      return result.value;
    });
    return { value, marked };
  }
  if (content && typeof content === 'object' && 'c' in content) {
    const children = markContent(content.c);
    return {
      value: { ...content, c: children.value },
      marked: children.marked,
    };
  }
  return { value: content, marked: false };
}

/** `[name]`, `[name, format, style?]`, `[name, branchKind, branches]` or `[name, 'tag', content]`; each branch is marked, since only one renders. */
function markPlaceholder(node: Json[]): Marked {
  const [name, kind, argument, ...rest] = node;
  if (
    typeof kind === 'string' &&
    branchKinds.has(kind) &&
    argument &&
    typeof argument === 'object' &&
    !Array.isArray(argument)
  ) {
    const branches = Object.entries(argument).map(
      ([key, branch]) => [key, markContent(branch)] as const
    );
    return {
      value: [
        name,
        kind,
        Object.fromEntries(branches.map(([key, { value }]) => [key, value])),
        ...rest,
      ],
      marked: branches.some(([, { marked }]) => marked),
    };
  }
  if (kind === 'tag') {
    const content = markContent(argument);
    return {
      value: [name, kind, content.value, ...rest],
      marked: content.marked,
    };
  }
  return { value: node, marked: false };
}

/**
 * Marks the first text of each message in a source catalog that `gt generate`
 * wrote, keeping placeholders intact, so a rendered message shows the marker
 * once.
 */
export function pseudoTranslate(
  catalog: Record<string, Json>
): Record<string, Json> {
  return Object.fromEntries(
    Object.entries(catalog).map(([hash, entry]) => [
      hash,
      markContent(entry).value,
    ])
  );
}

const hiddenElements = new Set(['script', 'style', 'template']);

function countInChildren(node: DefaultTreeAdapterMap['parentNode']): number {
  return tree.getChildNodes(node).reduce((count, child) => {
    if (tree.isTextNode(child)) {
      return (
        count +
        tree.getTextNodeContent(child).split(translationMarker).length -
        1
      );
    }
    if (
      tree.isElementNode(child) &&
      !hiddenElements.has(tree.getTagName(child))
    ) {
      return count + countInChildren(child);
    }
    return count;
  }, 0);
}

/** Counts translated messages in a page's rendered text, leaving out scripts, styles and templates, where a serialized catalog can sit. */
export function countRenderedTranslations(html: string): number {
  return countInChildren(parse(html));
}
