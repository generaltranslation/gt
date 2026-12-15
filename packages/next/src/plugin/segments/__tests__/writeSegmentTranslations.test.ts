import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeI18nConfig } from 'gt-i18n/internal';
import { expect, it, onTestFinished, vi } from 'vitest';
import { ServerI18nCache } from '../../../setup/ServerI18nCache';
import {
  writeLocalSegmentTranslations,
  writeSegmentTranslations,
} from '../writeSegmentTranslations';

function fixture() {
  const distDir = mkdtempSync(join(tmpdir(), 'gt-segments-'));
  onTestFinished(() => rmSync(distDir, { recursive: true, force: true }));
  const read = (locale: string) =>
    readFileSync(join(distDir, 'server', `segments.${locale}.json`), 'utf8');
  return { distDir, read };
}

it('round-trips only the assigned translations through the Node cache per locale', async () => {
  const { distDir, read } = fixture();
  const hashesBySegment = {
    cart: Object.freeze(['title', 'help', 'title', 'brand']),
    checkout: ['help', 'brand', 'pay'],
    HOISTED: ['brand'],
  };
  const title = ['Mon ', { t: 'strong', i: 1, c: 'panier' }];
  const fr = Object.freeze({
    title,
    help: 'Aide',
    brand: 'Boutique',
    unassigned: 'Accueil',
  });
  writeSegmentTranslations({
    distDir,
    locale: 'fr',
    translations: fr,
    hashesBySegment,
  });
  writeSegmentTranslations({
    distDir,
    locale: 'de-AT',
    translations: { title: 'Warenkorb', pay: 'Zahlen' },
    hashesBySegment,
  });

  expect(readdirSync(distDir)).toEqual(['server']);
  expect(JSON.parse(read('fr'))).toEqual({
    HOISTED: { brand: 'Boutique', unassigned: 'Accueil' },
    cart: { title, help: 'Aide' },
    checkout: { help: 'Aide' },
  });
  expect(JSON.parse(read('de-AT'))).toEqual({
    HOISTED: {},
    cart: { title: 'Warenkorb' },
    checkout: { pay: 'Zahlen' },
  });

  vi.stubGlobal('__generaltranslation', {});
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('_GENERALTRANSLATION_DIST_DIR', distDir);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr', 'de-AT'] });
  const cache = new ServerI18nCache({});
  expect(await cache.getSegmentTranslations('fr', 'cart')).toEqual({
    title,
    help: 'Aide',
  });
  expect(await cache.getSegmentTranslations('de-AT', 'cart')).toEqual({
    title: 'Warenkorb',
  });
  expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toEqual({
    brand: 'Boutique',
    unassigned: 'Accueil',
  });
});

it('hoists the full catalog without a mapping and replaces stale segments', () => {
  const { distDir, read } = fixture();
  const input = {
    distDir,
    locale: 'pt_BR',
    translations: { a: '', b: false, c: null },
  };
  writeSegmentTranslations({
    ...input,
    hashesBySegment: { page: ['c', 'a', 'b'] },
  });
  expect(JSON.parse(read(input.locale))).toEqual({
    HOISTED: {},
    page: input.translations,
  });
  writeSegmentTranslations({ ...input, hashesBySegment: {} });
  expect(JSON.parse(read(input.locale))).toEqual({
    HOISTED: input.translations,
  });
});

it('writes identical bytes regardless of catalog, segment or hash order', () => {
  const { distDir, read } = fixture();
  const input = { distDir, locale: 'fr' };
  writeSegmentTranslations({
    ...input,
    translations: { d: 'D', c: 'C', b: 'B', a: 'A' },
    hashesBySegment: { z: ['b', 'a', 'b'], x: ['a'] },
  });
  const first = read(input.locale);
  writeSegmentTranslations({
    ...input,
    translations: { a: 'A', b: 'B', c: 'C', d: 'D' },
    hashesBySegment: { x: ['a'], z: ['a', 'b'] },
  });
  expect(read(input.locale)).toBe(first);
});

it('treats prototype names as own keys and skips inherited translations', () => {
  const { distDir, read } = fixture();
  const own = { ['__proto__']: 'Texte' };
  const translations = Object.create(
    { inherited: 'Secret' },
    Object.getOwnPropertyDescriptors(own)
  );
  writeSegmentTranslations({
    distDir,
    locale: 'fr',
    translations,
    hashesBySegment: { ['__proto__']: ['__proto__', 'inherited'] },
  });
  expect(JSON.parse(read('fr'))).toEqual({
    HOISTED: {},
    ['__proto__']: own,
  });
});

it.each(['', '../fr', 'a/b', 'a\\b', 'fr.json'])(
  'rejects unsafe locale %j before writing',
  (locale) => {
    const { distDir } = fixture();
    expect(() =>
      writeSegmentTranslations({
        distDir,
        locale,
        translations: {},
        hashesBySegment: {},
      })
    ).toThrow('locale');
    expect(readdirSync(distDir)).toEqual([]);
  }
);

it.each(['[', 'null', '[]', '{"type":"GTJSON","data":{}}'])(
  'rejects a malformed local catalog %s without writing a partial table',
  (data) => {
    const { distDir } = fixture();
    writeFileSync(join(distDir, 'fr.json'), data);
    expect(() =>
      writeLocalSegmentTranslations({
        projectDir: distDir,
        distDir,
        catalog: '[locale].json',
        locales: ['fr'],
        hashesBySegment: {},
      })
    ).toThrow('fr.json');
    expect(readdirSync(distDir)).toEqual(['fr.json']);
  }
);
