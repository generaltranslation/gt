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

// On the store itself, so that every copy of this file reads it: the CommonJS and the ES module build can both be loaded.
const oneUser = Symbol.for(
  'generaltranslation.react-core.oneUserConditionStore'
);

/**
 * Sets up the condition store of an app that serves one user: it starts from
 * what the platform saved, and saves each change. It is what keeps the locale
 * there, for the provider and for the code outside components alike.
 */
export function createStoredConditionStore(storage: ConditionStorage): void {
  const conditionStore = new WritableConditionStore(readConditions(storage));
  const { setLocale, setRegion, setEnableI18n } = conditionStore;
  // Saved first: when the storage fails, nothing has changed, and the provider and the code outside components still agree.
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
  // Nothing has loaded yet, so any locale but the default renders the source until it has, and the listeners hear of it then.
  if (conditionStore.getLocale() !== getI18nConfig().getDefaultLocale()) {
    markStartedInSource(conditionStore);
  }
}

/** Whether the store is one an app that serves one user keeps its locale in, which code outside components can read at any time. */
export function keepsOneUsersLocale(
  conditionStore: ReadonlyConditionStoreInterface
): boolean {
  return oneUser in conditionStore;
}
