import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { createFileMapping } from '../fileMapping.js';
import { TEMPLATE_FILE_NAME } from '../../../utils/constants.js';
import { getRelative } from '../../../fs/findFilepath.js';

describe('createFileMapping', () => {
  it('uses a relative output path for GTJSON template files', () => {
    const outputPath = path.resolve('public/gt/[locale].json');

    const mapping = createFileMapping(
      {},
      { gt: outputPath },
      {},
      {},
      ['es'],
      'en'
    );

    expect(mapping.es[TEMPLATE_FILE_NAME]).toBe('public/gt/es.json');
  });

  it('uses the transformation format extension for mapped output files', () => {
    const sourcePath = path.resolve('locales/en/messages.pot');
    const placeholderPath = path.resolve('locales/[locale]/messages.pot');

    const mapping = createFileMapping(
      { pot: [sourcePath] },
      { pot: [placeholderPath] },
      {},
      { pot: 'PO' },
      ['fr'],
      'en'
    );

    expect(mapping.fr['locales/en/messages.pot']).toBe(
      'locales/fr/messages.po'
    );
  });

  it('substitutes every filename and locale token with literal text', () => {
    const source = path.resolve('docs/price$&.draft.mdx');
    const mapping = createFileMapping(
      { mdx: [source] },
      { mdx: [source] },
      { mdx: '[locale]/*-*.[locale].mdx' },
      {},
      ['fr'],
      'en'
    );

    expect(mapping.fr[getRelative(source)]).toBe(
      'docs/fr/price$&-price$&.fr.mdx'
    );
  });

  it('identifies the file transform when a configured match is malformed', () => {
    const source = path.resolve('docs/guide.mdx');
    expect(() =>
      createFileMapping(
        { mdx: [source] },
        { mdx: [source] },
        { mdx: [{ match: '^docs/(.*', replace: 'fr/$1' }] },
        {},
        ['fr'],
        'en'
      )
    ).toThrow(/files\.mdx\.transform\[0\]\.match/);
  });

  it('distinguishes escaped braces from locale placeholders in a configured regex', () => {
    const files = ['one', 'two'].map((name) =>
      path.resolve(`docs/{locale}/en/${name}.mdx`)
    );
    const mapping = createFileMapping(
      { mdx: files },
      { mdx: files },
      {
        mdx: {
          match: '^docs/\\{locale}/{locale}/(.*)$',
          replace: '{locale}/$1',
        },
      },
      {},
      ['fr'],
      'en'
    );

    expect(mapping.fr['docs/{locale}/en/one.mdx']).toBe('fr/one.mdx');
    expect(mapping.fr['docs/{locale}/en/two.mdx']).toBe('fr/two.mdx');
  });

  it('treats parentheses in locale names as text without changing capture groups', () => {
    const files = ['English (India)', 'English India'].map((name) =>
      path.resolve(`docs/${name}/guide.mdx`)
    );
    const mapping = createFileMapping(
      { mdx: files },
      { mdx: files },
      { mdx: { match: '^docs/{localeName}/(.*)$', replace: 'fr/$1' } },
      {},
      ['fr'],
      'en-IN'
    );

    expect(mapping.fr['docs/English (India)/guide.mdx']).toBe('fr/guide.mdx');
    expect(mapping.fr['docs/English India/guide.mdx']).toBe(
      'docs/English India/guide.mdx'
    );
  });

  it('keeps a numeric locale property separate from a preceding backreference', () => {
    const source = path.resolve('docs/aa419.mdx');
    const mapping = createFileMapping(
      { mdx: [source] },
      { mdx: [source] },
      { mdx: { match: '^docs/(a)\\1{regionCode}\\.mdx$', replace: '$1.mdx' } },
      {},
      ['fr'],
      'es-419'
    );

    expect(mapping.fr[getRelative(source)]).toBe('a.mdx');
  });

  describe('non-canonical locale tags', () => {
    // A locale written as "fr-ca" canonicalizes to "fr-CA". Everything that
    // names a path must use the tag as configured, because [locale]
    // substitution and static URL localization both use it verbatim. If
    // {locale} canonicalized here, content would be written to docs/fr-CA/
    // while links pointed at /docs/fr-ca/.
    const mapWith = (transform: { match: string; replace: string }) =>
      createFileMapping(
        { mdx: [path.resolve('docs/guide.mdx')] },
        { mdx: [path.resolve('docs/guide.mdx')] },
        { mdx: transform },
        {},
        ['fr-ca', 'ja-jp'],
        'en'
      );

    it('uses the configured tag, not the canonical one, for object transforms', () => {
      const mapping = mapWith({
        match: '^docs/(.*)$',
        replace: 'docs/{locale}/$1',
      });

      expect(mapping['fr-ca']['docs/guide.mdx']).toBe('docs/fr-ca/guide.mdx');
      expect(mapping['ja-jp']['docs/guide.mdx']).toBe('docs/ja-jp/guide.mdx');
    });

    it('uses the configured tag for array transforms', () => {
      const mapping = createFileMapping(
        { json: [path.resolve('docs/oas/api.json')] },
        { json: [path.resolve('docs/oas/api.json')] },
        {
          json: [{ match: '^docs/oas/(.*)$', replace: 'docs/{locale}/oas/$1' }],
        },
        {},
        ['fr-ca'],
        'en'
      );

      expect(mapping['fr-ca']['docs/oas/api.json']).toBe(
        'docs/fr-ca/oas/api.json'
      );
    });

    it('agrees with the [locale] substitution used by the string transform form', () => {
      // The string form of transform has always substituted [locale]
      // verbatim. The object form must produce the same directory.
      const objectForm = mapWith({
        match: '^docs/(.*)$',
        replace: 'docs/{locale}/$1',
      });
      const stringForm = createFileMapping(
        { mdx: [path.resolve('docs/guide.mdx')] },
        { mdx: [path.resolve('docs/[locale]/guide.mdx')] },
        {},
        {},
        ['fr-ca'],
        'en'
      );

      expect(objectForm['fr-ca']['docs/guide.mdx']).toBe(
        stringForm['fr-ca']['docs/guide.mdx']
      );
    });

    it('leaves already-canonical tags unchanged', () => {
      const mapping = createFileMapping(
        { mdx: [path.resolve('docs/guide.mdx')] },
        { mdx: [path.resolve('docs/guide.mdx')] },
        { mdx: { match: '^docs/(.*)$', replace: 'docs/{locale}/$1' } },
        {},
        ['fr-CA', 'ja'],
        'en'
      );

      expect(mapping['fr-CA']['docs/guide.mdx']).toBe('docs/fr-CA/guide.mdx');
      expect(mapping['ja']['docs/guide.mdx']).toBe('docs/ja/guide.mdx');
    });

    it('still exposes canonical values via explicitly-named properties', () => {
      const mapping = mapWith({
        match: '^docs/(.*)$',
        replace: 'docs/{languageCode}-{regionCode}/$1',
      });

      expect(mapping['fr-ca']['docs/guide.mdx']).toBe('docs/fr-CA/guide.mdx');
    });
  });

  describe('Android resource directory qualifiers', () => {
    it.each(['object', 'array'])(
      'matches literal locale qualifiers and preserves regex captures in %s transforms',
      (form) => {
        const files = ['b+zh+Hans', 'bzhHans'].map((tag) =>
          path.resolve(`res/values-${tag}/ui12.xml`)
        );
        const transform = {
          match: '^res/values-{locale}/(ui\\d{2})\\.xml$',
          replace: 'res/values-{locale}/$1.xml',
        };
        const fallback = { replace: 'res/fallback.xml' };
        const mapping = createFileMapping(
          { androidStrings: files },
          { androidStrings: files },
          {
            androidStrings:
              form === 'array' ? [transform, fallback] : transform,
          },
          {},
          ['fr-CA'],
          'zh-Hans'
        )['fr-CA'];

        expect(mapping['res/values-b+zh+Hans/ui12.xml']).toBe(
          'res/values-fr-rCA/ui12.xml'
        );
        expect(mapping['res/values-bzhHans/ui12.xml']).toBe(
          form === 'array' ? 'res/fallback.xml' : 'res/values-bzhHans/ui12.xml'
        );
      }
    );

    // A transform runs against the already-resolved translated path, so the
    // form that matters is a placeholder with no [locale] in it: the transform
    // is what routes the file per locale, and its `{locale}` has to spell the
    // directory the same way `resolveLocaleFiles` would.
    const source = path.resolve('res/values/strings.xml');
    const unlocalized = path.resolve('res/values/strings.xml');

    const androidMapping = (
      transform: Record<string, unknown>,
      locale: string
    ) =>
      createFileMapping(
        { androidStrings: [source] },
        { androidStrings: [unlocalized] },
        { androidStrings: transform } as never,
        {},
        [locale],
        'en'
      )[locale][getRelative(source)];

    it('uses the qualifier in an array-form transform', () => {
      expect(
        androidMapping(
          [{ match: 'res/values/(.*)', replace: 'res/values-{locale}/$1' }],
          'fr-CA'
        )
      ).toBe('res/values-fr-rCA/strings.xml');
    });

    it('uses the qualifier in an object-form transform', () => {
      expect(
        androidMapping(
          { match: 'res/values/(.*)', replace: 'res/values-{locale}/$1' },
          'zh-Hans'
        )
      ).toBe('res/values-b+zh+Hans/strings.xml');
    });

    it('uses the qualifier with the [locale] placeholder', () => {
      const placeholder = path.resolve('res/values-[locale]/strings.xml');
      const mapping = createFileMapping(
        { androidStrings: [path.resolve('res/values-en/strings.xml')] },
        { androidStrings: [placeholder] },
        {},
        {},
        ['fr-CA'],
        'en'
      );
      expect(
        mapping['fr-CA'][getRelative(path.resolve('res/values-en/strings.xml'))]
      ).toBe('res/values-fr-rCA/strings.xml');
    });

    it('leaves every other file type verbatim', () => {
      const jsonSource = path.resolve('i18n/source.json');
      const mapping = createFileMapping(
        { json: [jsonSource] },
        { json: [jsonSource] },
        {
          json: [{ match: 'i18n/source.json', replace: 'i18n/{locale}.json' }],
        },
        {},
        ['fr-CA'],
        'en'
      );
      expect(mapping['fr-CA'][getRelative(jsonSource)]).toBe('i18n/fr-CA.json');
    });
  });
});
