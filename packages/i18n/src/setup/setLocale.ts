import { getWritableConditionStore } from '../condition-store/singleton-operations';
import { getI18nCache } from '../i18n-cache/singleton-operations';
import type { WritableConditionStoreInterface } from '../i18n-cache/types';
import type { LocaleCandidates } from '../i18n-config/I18nConfig';
import { getI18nConfig } from '../i18n-config/singleton-operations';
import { getLocaleChanges, tellListeners } from './localeChanges';

/**
 * Change the current locale, in a program set up with `initializeGT()` from
 * `gt-i18n`. The locale changes once its translations have loaded,
 * so `t` and `m` never render a locale that is still loading. When calls
 * overlap, the latest one wins. When the translations fail to load, the
 * promise rejects and the locale stays as it was.
 * @param locale - The locale to change to, or locales in order of preference
 *
 * @example
 * await setLocale('de');
 * t`Save`; // 'Speichern'
 */
export async function setLocale(
  locale: NonNullable<LocaleCandidates>
): Promise<void> {
  const i18nConfig = getI18nConfig();
  const nextLocale = i18nConfig.resolveSupportedLocale(locale);
  const conditionStore: WritableConditionStoreInterface =
    getWritableConditionStore();
  if (conditionStore.changesExternally) {
    // Compared as the config reads both, so no spelling of the locale the store has asks for a change.
    const current = i18nConfig.resolveSupportedLocale(
      conditionStore.getLocale()
    );
    if (current !== nextLocale) conditionStore.setLocale(nextLocale);
    return;
  }
  const changes = getLocaleChanges();
  const change = ++changes.latest;
  await getI18nCache().ensureTranslations(nextLocale);
  // initializeGT() has replaced the store this change was for.
  if (conditionStore !== getWritableConditionStore()) return;
  // Already the locale; if its translations only just arrived, the cache told the listeners.
  if (conditionStore.getLocale() === nextLocale) return;
  // A later call has taken over.
  if (change !== changes.latest) return;
  conditionStore.setLocale(nextLocale);
  // A store that did not take the change has nothing to tell.
  if (conditionStore.getLocale() !== nextLocale) return;
  changes.startedInSource.delete(conditionStore);
  tellListeners(nextLocale);
}

/** Changes the region and tells the `onLocaleChange()` listeners, since what `t` and `m` format may have changed. */
export function setRegion(region: string | undefined): void {
  const conditionStore = getWritableConditionStore();
  const before = conditionStore.getRegion();
  conditionStore.setRegion(region);
  if (conditionStore.getRegion() !== before) {
    tellListeners(conditionStore.getLocale());
  }
}

/** Turns translation on or off and tells the `onLocaleChange()` listeners, since `t` and `m` render the source while it is off. */
export function setEnableI18n(enableI18n: boolean): void {
  const conditionStore = getWritableConditionStore();
  const before = conditionStore.getEnableI18n();
  conditionStore.setEnableI18n(enableI18n);
  if (conditionStore.getEnableI18n() !== before) {
    tellListeners(conditionStore.getLocale());
  }
}
