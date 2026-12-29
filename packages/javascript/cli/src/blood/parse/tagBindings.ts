import type { MessageTree } from '@generaltranslation/icu';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import { identifier } from '../generate/render.js';

/** Assign one Blood handler field per tag, avoiding the method's existing fields. */
export function tagBindings(tree: MessageTree, fields: Iterable<string>) {
  const tags = new Map<string, string>();
  const used = new Set(fields);
  forEachPlaceholder(tree, (node) => {
    if (node[1] !== 'tag' || tags.has(node[0])) return;
    let key = node[0].replace(/[^A-Za-z0-9_]/g, '_');
    try {
      identifier(key);
    } catch {
      key = 'link_' + key;
    }
    while (used.has(key)) key = 'link_' + key;
    used.add(key);
    tags.set(node[0], key);
  });
  return tags;
}
