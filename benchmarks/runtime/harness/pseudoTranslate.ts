/** Text that every translated string starts with, so output can be checked for translations. */
export const translationMarker = '‹fr›';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const branchKinds = new Set(['select', 'plural', 'selectordinal']);

function prefix(text: string): string {
  return `${translationMarker}${text}`;
}

/** A message's content: text, or a list of text, placeholder nodes (arrays) and `<T>` elements (objects). */
function translateTree(content: Json): Json {
  if (typeof content === 'string') return prefix(content);
  if (!Array.isArray(content)) return content;
  return content.map((child) => {
    if (typeof child === 'string') return prefix(child);
    if (Array.isArray(child)) return translateNode(child);
    return translateJsx(child);
  });
}

/** A placeholder: `[name]`, `[name, format, style?]`, `[name, branchKind, branches]` or `[name, 'tag', content]`. */
function translateNode(node: Json[]): Json {
  const [name, kind, argument, ...rest] = node;
  if (
    typeof kind === 'string' &&
    branchKinds.has(kind) &&
    argument &&
    typeof argument === 'object' &&
    !Array.isArray(argument)
  ) {
    const branches = Object.fromEntries(
      Object.entries(argument).map(([key, value]) => [
        key,
        translateTree(value),
      ])
    );
    return [name, kind, branches, ...rest];
  }
  if (kind === 'tag') return [name, kind, translateTree(argument), ...rest];
  return node;
}

/** `<T>` content: text, elements, or a list of both; an element's children sit under `c`. */
function translateJsx(content: Json): Json {
  if (typeof content === 'string') return prefix(content);
  if (Array.isArray(content)) return content.map(translateJsx);
  if (content && typeof content === 'object') {
    return Object.fromEntries(
      Object.entries(content).map(([key, value]) => [
        key,
        key === 'c' ? translateJsx(value) : value,
      ])
    );
  }
  return content;
}

/**
 * Prefixes the text of each message in a source catalog that `gt generate`
 * wrote, keeping placeholders intact: a string or array entry is a message
 * tree, an object entry is `<T>` content.
 */
export function pseudoTranslate(
  catalog: Record<string, Json>
): Record<string, Json> {
  return Object.fromEntries(
    Object.entries(catalog).map(([hash, entry]) => [
      hash,
      typeof entry === 'object' && entry !== null && !Array.isArray(entry)
        ? translateJsx(entry)
        : translateTree(entry),
    ])
  );
}
