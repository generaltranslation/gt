import type { Updates } from 'generaltranslation';
import type { MessageTree } from '@generaltranslation/icu';
import { isLiteralIcuString } from 'generaltranslation/id';

/**
 * The update of a message tree. Text that ICU reads as itself is uploaded as
 * that ICU string, whose key it shares, so its translations are ICU strings
 * wherever the key is read.
 */
export function createMessageUpdate(
  tree: MessageTree,
  metadata: Updates[number]['metadata']
): Updates[number] {
  return typeof tree === 'string' && isLiteralIcuString(tree)
    ? { dataFormat: 'ICU', source: tree, metadata }
    : { dataFormat: 'MESSAGE_TREE', source: tree, metadata };
}
