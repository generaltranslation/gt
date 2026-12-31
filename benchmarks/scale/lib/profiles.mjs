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

const MINIMUMS = { locales: 2, sections: 1, components: 1, catalogSize: 1 };

function toNumber(text) {
  return text.trim() === '' ? NaN : Number(text);
}

export function leafRouteCounts(profile) {
  const leaves = Math.max(0, profile.routes - profile.sections - 1);
  return { leaves, dynamic: Math.round(leaves * profile.dynamicRouteRatio) };
}

function parseOverride(key, raw, current) {
  const fail = (expected) => {
    throw new Error(`--set ${key}=${raw}: expected ${expected}.`);
  };
  const isCount = (value, min) => Number.isInteger(value) && value >= min;
  if (Array.isArray(current)) {
    const range = String(raw).split(',').map(toNumber);
    if (
      range.length !== 2 ||
      !range.every((value) => isCount(value, 0)) ||
      range[0] > range[1]
    ) {
      fail('two whole numbers "min,max" with 0 <= min <= max');
    }
    return range;
  }
  const value = toNumber(String(raw));
  if (key.endsWith('Ratio')) {
    if (!(value >= 0 && value <= 1)) fail('a number from 0 to 1');
    return value;
  }
  const min = MINIMUMS[key] ?? 0;
  if (!isCount(value, min)) fail(`a whole number of at least ${min}`);
  return value;
}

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
    profile[key] = parseOverride(key, raw, base[key]);
  }
  if (profile.locales - 1 > LOCALE_POOL.length) {
    throw new Error(
      `locales must be at most ${LOCALE_POOL.length + 1} (including the default locale).`
    );
  }
  const { leaves, dynamic } = leafRouteCounts(profile);
  if (dynamic < 1 || dynamic >= leaves) {
    throw new Error(
      `routes=${profile.routes}, sections=${profile.sections} and dynamicRouteRatio=${profile.dynamicRouteRatio} give ${leaves} leaf pages, ${dynamic} of them dynamic; the benchmark needs at least one dynamic and one static leaf page.`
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
