import { hashSource, hashString } from 'generaltranslation/id';
import type { LookupOptions } from '../translation-functions/types/options';
import type { Content } from '@generaltranslation/format';
import { createBoundedHashCache } from './boundedHashCache';

// Unhashed <T> and runtime lookups re-hash the same canonical payload on every render;
// bound both entry count and key length so dynamic runtime text cannot grow memory without limit.
const cachedHashString = /* @__PURE__ */ createBoundedHashCache(
  hashString,
  2048
);

/** The hash of content in any data format: its catalog key. */
export function hashContent<T extends Content>(
  content: T,
  options: LookupOptions
): string {
  const metadataOptions = options as {
    $_hash?: string;
    $context?: string;
    $id?: string;
    $maxChars?: number;
    $requiresReview?: boolean;
  };
  if (metadataOptions.$_hash != null) {
    return metadataOptions.$_hash;
  }

  return hashSource(
    {
      source: content,
      context: metadataOptions.$context,
      maxChars: metadataOptions.$maxChars,
      requiresReview: metadataOptions.$requiresReview,
      dataFormat: options.$format,
    },
    cachedHashString
  );
}
