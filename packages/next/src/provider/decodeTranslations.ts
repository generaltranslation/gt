import type { Content } from '@generaltranslation/format';
import type { GTSegmentProps } from '../utils/types';
import type { CompactTranslations } from './encodeTranslations';

export function decodeTranslations([
  keys,
  json,
]: CompactTranslations): GTSegmentProps['translations'] {
  const bytes = atob(keys);
  const values: Content[] = JSON.parse(json);
  const translations: GTSegmentProps['translations'] = {};
  const hex = Array.from({ length: 256 }, (_, byte) =>
    byte.toString(16).padStart(2, '0')
  );
  let offset = 0;
  for (const value of values) {
    let key = '';
    for (let i = 0; i < 8; i++) {
      // atob returns one byte per character, eight per encoded key.
      key += hex[bytes.charCodeAt(offset++)]!;
    }
    translations[key] = value;
  }
  return translations;
}
