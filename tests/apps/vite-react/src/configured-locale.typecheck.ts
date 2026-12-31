import {
  createOrUpdateBrowserConditionStore,
  getDefaultLocale,
  getLocale,
  setLocale,
} from 'gt-react';

// What an app reads is a plain string it can reassign.
let locale = getDefaultLocale();
locale = getLocale();
locale = 'fr';

// What an app asks for is a plain string too.
void setLocale(locale);

const conditionStore = createOrUpdateBrowserConditionStore({});
// @ts-expect-error A store takes a locale the config matched, not raw input.
conditionStore.setLocale('fr-FR');
