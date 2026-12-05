export const LOCALE_POOL = [
  'fr',
  'es',
  'de',
  'ja',
  'pt',
  'it',
  'ko',
  'zh',
  'nl',
  'sv',
  'pl',
  'tr',
  'ru',
  'ar',
  'he',
  'hi',
  'id',
  'th',
  'vi',
  'cs',
  'da',
  'fi',
  'nb',
  'el',
  'hu',
  'ro',
  'uk',
  'ms',
  'bg',
];

export const profiles = {
  small: {
    locales: 3,
    sections: 2,
    routes: 6,
    components: 16,
    clientComponentRatio: 0.6,
    entriesPerComponent: [3, 6],
    entriesPerPage: [3, 6],
    catalogEntries: 40,
    catalogSize: 20,
    componentsPerPage: [3, 6],
    dynamicRouteRatio: 0.5,
    layoutEntries: 12,
  },
  medium: {
    locales: 10,
    sections: 6,
    routes: 40,
    components: 150,
    clientComponentRatio: 0.6,
    entriesPerComponent: [5, 12],
    entriesPerPage: [6, 12],
    catalogEntries: 900,
    catalogSize: 100,
    componentsPerPage: [6, 12],
    dynamicRouteRatio: 0.5,
    layoutEntries: 40,
  },
  large: {
    locales: 30,
    sections: 16,
    routes: 220,
    components: 850,
    clientComponentRatio: 0.65,
    entriesPerComponent: [6, 14],
    entriesPerPage: [8, 16],
    catalogEntries: 6000,
    catalogSize: 200,
    componentsPerPage: [8, 16],
    dynamicRouteRatio: 0.95,
    layoutEntries: 120,
  },
};

export const profileNames = Object.keys(profiles);

export function resolveProfile(name, overrides = {}) {
  const base = profiles[name];
  if (!base) {
    throw new Error(
      `Unknown profile "${name}". Expected one of: ${profileNames.join(', ')}.`
    );
  }
  const profile = { name, ...base };
  for (const [key, raw] of Object.entries(overrides)) {
    if (!(key in base)) {
      throw new Error(
        `Unknown profile parameter "${key}". Expected one of: ${Object.keys(base).join(', ')}.`
      );
    }
    profile[key] = Array.isArray(base[key])
      ? String(raw).split(',').map(Number)
      : Number(raw);
  }
  if (profile.locales - 1 > LOCALE_POOL.length) {
    throw new Error(
      `locales must be at most ${LOCALE_POOL.length + 1} (including the default locale).`
    );
  }
  return profile;
}

export function profileLocales(profile) {
  return {
    defaultLocale: 'en',
    locales: LOCALE_POOL.slice(0, profile.locales - 1),
  };
}

export function parseOverrides(pairs) {
  const overrides = {};
  for (const pair of pairs) {
    const index = pair.indexOf('=');
    if (index <= 0) {
      throw new Error(`Expected --set key=value, got "${pair}".`);
    }
    overrides[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return overrides;
}
