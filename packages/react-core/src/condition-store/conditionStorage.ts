import type { LocaleCandidates } from 'gt-i18n/internal';
import { getI18nConfig } from '../setup/i18nConfig';

/**
 * Where a platform keeps what the visitor chose between visits: cookies in a
 * browser, native storage in an app.
 */
export type ConditionStorage = {
  /** The locale saved under `name`, then the platform's own languages. */
  readLocale(name: string): LocaleCandidates;
  get(name: string): string | undefined;
  set(name: string, value: string): void;
};

type Conditions = {
  locale: string;
  region: string | undefined;
  enableI18n: boolean;
};

/** What the visitor saved, under the names and in the values of the web's cookies. */
export function readConditions(storage: ConditionStorage): Conditions {
  const i18nConfig = getI18nConfig();
  return {
    locale: i18nConfig.resolveSupportedLocale(
      storage.readLocale(i18nConfig.getLocaleCookieName())
    ),
    // An empty region is no region.
    region: storage.get(i18nConfig.getRegionCookieName()) || undefined,
    // On unless the saved value says otherwise.
    enableI18n:
      (storage.get(i18nConfig.getEnableI18nCookieName()) ?? 'true') === 'true',
  };
}

export function saveConditions(
  storage: ConditionStorage,
  conditions: Partial<Conditions>
): void {
  const i18nConfig = getI18nConfig();
  if (conditions.locale !== undefined) {
    storage.set(i18nConfig.getLocaleCookieName(), conditions.locale);
  }
  if ('region' in conditions) {
    storage.set(i18nConfig.getRegionCookieName(), conditions.region ?? '');
  }
  if (conditions.enableI18n !== undefined) {
    storage.set(
      i18nConfig.getEnableI18nCookieName(),
      conditions.enableI18n ? 'true' : 'false'
    );
  }
}
