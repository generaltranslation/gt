import type { eventWithTime } from '@rrweb/types';

/** Per-locale text overlay: locale → (rrweb node id → translated text). */
export type LocaleTextOverlay = Record<string, Record<number, string>>;

/** Passed to `start()` — the locales this recording traces, SOURCE FIRST. */
export type RecorderConfig = {
  /** Traced locales with the recorded source locale first (`locales[0]`). */
  readonly locales: readonly string[];
};

/** The finished recording: the rrweb stream + the harvested per-locale overlay. */
export type RecorderBundle = {
  /** rrweb event stream, including embedded `gt-nav`, `gt-locales`, and `gt-i18n` custom events. */
  events: eventWithTime[];
  /** Traced locales with the recorded source locale first (`locales[0]`). */
  locales: string[];
  /** Map of locale code to rrweb node ID and translated text pairs. */
  overlay: LocaleTextOverlay;
};

/** 'idle' → 'recording' → 'preparing' (harvest running after stop) → 'idle'. */
export type RecorderStatus = 'idle' | 'recording' | 'preparing';

/**
 * Capture framing. While recording, the content region is reflowed into a centered
 * box of this aspect so the replay looks the same on any monitor. 'none' records
 * the region at its natural size.
 */
export type FrameOption = 'none' | '16:9' | { aspect: number };

/** 16:9 as a numeric ratio — the default capture aspect. */
export const ASPECT_16_9 = 16 / 9;

/** Resolve a FrameOption to a numeric aspect ratio, or null for 'none'. */
export function aspectOf(frame: FrameOption | undefined): number | null {
  if (frame === '16:9') return ASPECT_16_9;
  if (frame && typeof frame === 'object' && frame.aspect > 0)
    return frame.aspect;
  return null;
}

/**
 * Load a locale's published translations (hash → content). Mirrors GT's own
 * `loadTranslations`; a GT app resolves it through the app's configured loader / the CDN
 * so the harvest reads the site's OWN translations without hardcoding a source.
 */
export type TranslationsLoader = (locale: string) => Promise<unknown>;

export type HarvestOptions = {
  /**
   * Loads a locale's hash-to-content translation catalog. Without it, the
   * overlay is empty and replay renders the source locale.
   */
  loadTranslations?: TranslationsLoader;
  /**
   * Maps a bare source string (for example, static `` t`Save` `` from `useGT()`
   * or `getGT()`) to the message hash used in the catalog. Omit it to harvest
   * only `<T>` content carrying a DOM hash.
   */
  hashSourceText?: (text: string) => string | undefined;
  /**
   * Identifies the locale visible on screen during recording. Defaults to the
   * cookie named by `localeCookieName`, then `locales[0]`.
   */
  sourceLocale?: string;
  /**
   * Cookie name checked for the active locale when `sourceLocale` is omitted.
   */
  localeCookieName?: string;
};

/**
 * Custom rrweb event tags the recorder emits — the bundle's wire format.
 * `nav` marks SPA navigations, `locales` records the traced locale set, `i18n`
 * carries the harvested overlay (spliced in after the FullSnapshot).
 */
export const GT_EVENT = {
  /** Records SPA navigation transitions during capture. */
  nav: 'gt-nav',
  /** Embeds the traced `locales` array and source locale in the stream. */
  locales: 'gt-locales',
  /** Embeds the harvested `LocaleTextOverlay` after the full snapshot. */
  i18n: 'gt-i18n',
} as const;

/** Default content-region selector: the <main> landmark, or an explicit marker. */
export const DEFAULT_CONTENT_SELECTOR = 'main, [data-gt-content]';
