import type { Content } from '@generaltranslation/format';
import { Hash } from '../TranslationsCache';

/**
 * Translations loader function type
 */
export type TranslationsLoader = (
  /** The resolved locale code whose catalog is being loaded. */
  locale: string
) => Promise<unknown>;

/**
 * Safe translations loader function type
 * @returns A promise that resolves to a mapping of strings to {@link Translation},
 * or to nothing when a custom loader resolves nothing
 */
export type SafeTranslationsLoader<T extends Content> = (
  locale: string
) => Promise<Record<Hash, T> | null | undefined>;
