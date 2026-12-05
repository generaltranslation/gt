import type { Updates } from 'generaltranslation';
import type { MessageTree } from '@generaltranslation/icu';
import { getMessageTreeDataFormat } from 'generaltranslation/id';

/** The update of a message tree, in the data format it is stored in. */
export function createMessageUpdate(
  tree: MessageTree,
  metadata: Updates[number]['metadata']
): Updates[number] {
  return getMessageTreeDataFormat(tree) === 'ICU'
    ? { dataFormat: 'ICU', source: tree as string, metadata }
    : { dataFormat: 'MESSAGE_TREE', source: tree, metadata };
}
