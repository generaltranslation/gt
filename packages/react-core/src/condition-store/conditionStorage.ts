import {
  markStartedInSource,
  WritableConditionStore,
  type LocaleCandidates,
  type ReadonlyConditionStoreInterface,
} from 'gt-i18n/internal';
import { getI18nConfig } from '../setup/i18nConfig';
import { setReadonlyConditionStore } from './singleton-operations';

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

export type Conditions = {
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

// A registered symbol on the store, so the CommonJS and the ES module copy of this file agree.
const oneUser = Symbol.for(
  'generaltranslation.react-core.oneUserConditionStore'
);

/** Creates the condition store of an app that serves one user: it starts from what the platform saved, and saves each change. */
export function createStoredConditionStore(storage: ConditionStorage): void {
  const conditionStore = new WritableConditionStore(readConditions(storage));
  const { setLocale, setRegion, setEnableI18n } = conditionStore;
  // Saved first, so a storage that throws leaves the store unchanged.
  conditionStore.setLocale = (candidates) => {
    const locale = getI18nConfig().resolveSupportedLocale(candidates);
    saveConditions(storage, { locale });
    setLocale(locale);
  };
  conditionStore.setRegion = (region) => {
    saveConditions(storage, { region });
    setRegion(region);
  };
  conditionStore.setEnableI18n = (enableI18n) => {
    saveConditions(storage, { enableI18n });
    setEnableI18n(enableI18n);
  };
  Object.defineProperty(conditionStore, oneUser, { value: true });
  setReadonlyConditionStore(conditionStore);
  // Nothing has loaded yet, so any locale but the default renders the source for now.
  if (conditionStore.getLocale() !== getI18nConfig().getDefaultLocale()) {
    markStartedInSource(conditionStore);
  }
}

/** Whether `createStoredConditionStore()` made the store, so code outside components can read its locale. */
export function keepsOneUsersLocale(
  conditionStore: ReadonlyConditionStoreInterface
): boolean {
  return oneUser in conditionStore;
}
