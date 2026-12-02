import { getWritableConditionStore } from '../condition-store/singleton-operations';
import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import { getI18nCache } from '../i18n-cache/singleton-operations';
import type { LocaleCandidates } from '../i18n-config/I18nConfig';
import { getI18nConfig } from '../i18n-config/singleton-operations';
import { tellListeners } from '../condition-store/currentConditions';

// Global like the locale itself, so the CommonJS and the ES module build of
// this file agree on which change is the latest.
const localeChanges = createGlobalSingleton<{
  latest: number;
  /** The condition stores that render source text because their starting locale failed to load in initializeGT(). */
  startedInSource: WeakSet<object>;
}>({
  namespace: 'i18n',
  key: 'localeChanges',
  notInitialized: () => 'No locale change has been made',
});

function getLocaleChanges() {
  if (!localeChanges.isInitialized()) {
    localeChanges.set({
      latest: 0,
      startedInSource: new WeakSet(),
    });
  }
  return localeChanges.get();
}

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
  const nextLocale = getI18nConfig().resolveSupportedLocale(locale);
  const conditionStore = getWritableConditionStore();
  const changes = getLocaleChanges();
  const change = ++changes.latest;
  await getI18nCache().ensureTranslations(nextLocale);
  // initializeGT() has replaced the store this change was for.
  if (conditionStore !== getWritableConditionStore()) return;
  if (conditionStore.getLocale() === nextLocale) {
    // Already the locale. Listeners hear of it once, when it was rendering source text: from the first call to load it, even one a later call has taken over from.
    if (!changes.startedInSource.delete(conditionStore)) return;
  } else {
    // A later call has taken over.
    if (change !== changes.latest) return;
    conditionStore.setLocale(nextLocale);
    changes.startedInSource.delete(conditionStore);
  }
  tellListeners();
}

/** For initializeGT(), when the starting locale failed to load: listeners hear of it once a later setLocale() loads it. */
export function markStartedInSource(conditionStore: object): void {
  getLocaleChanges().startedInSource.add(conditionStore);
}
