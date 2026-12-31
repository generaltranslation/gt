import { RESERVED_NAME_PREFIX } from '@generaltranslation/icu/internal';
import { GTUnindexedSelectElement } from './types';
import {
  TYPE,
  type MessageFormatElement,
} from '@generaltranslation/icu/parser';

// Visit any _gt_ select
export function isGTUnindexedSelectElement(
  child: MessageFormatElement
): child is GTUnindexedSelectElement {
  return (
    child.type === TYPE.select &&
    child.value === RESERVED_NAME_PREFIX &&
    !!child.options.other &&
    (child.options.other.value.length === 0 ||
      (child.options.other.value.length > 0 &&
        child.options.other.value[0]?.type === TYPE.literal))
  );
}
