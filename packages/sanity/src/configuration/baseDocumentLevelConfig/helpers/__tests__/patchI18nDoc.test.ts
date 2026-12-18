import { afterEach, assert, describe, expect, test, vi } from 'vitest';
import type { SanityClient, SanityDocument } from 'sanity';
import { pluginConfig } from '../../../../adapter/core';
import { BaseDocumentMerger } from '../../../../serialization/BaseDocumentMerger';
import { patchI18nDoc } from '../patchI18nDoc';

describe('patchI18nDoc', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('preserves existing translated dedupe fields during re-import', async () => {
    vi.spyOn(pluginConfig, 'getIgnoreFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getSkipFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getDedupeFields').mockReturnValue([
      { fields: [{ property: '$.slug', type: 'slug' }] },
    ]);

    const commit = vi.fn().mockResolvedValue({});
    const patch = vi.fn().mockReturnValue({ commit });
    const client = { patch } as unknown as SanityClient;

    await patchI18nDoc(
      'doc-1',
      'drafts.doc-1-es',
      {
        _id: 'doc-1',
        _type: 'article',
        title: 'About',
        slug: { _type: 'slug', current: 'about' },
      },
      {
        _id: 'doc-1',
        _type: 'article',
        title: 'Acerca de',
      },
      { title: 'Acerca de' },
      client,
      {
        _id: 'drafts.doc-1-es',
        _type: 'article',
        title: 'Acerca de',
        slug: { _type: 'slug', current: 'custom-spanish-slug' },
      }
    );

    expect(patch).toHaveBeenCalledWith('drafts.doc-1-es', {
      set: expect.objectContaining({
        title: 'Acerca de',
        slug: { _type: 'slug', current: 'custom-spanish-slug' },
      }),
    });
  });

  describe('skipFields on re-import over an existing translation', () => {
    const image = (ref: string) => ({
      _type: 'image',
      asset: { _type: 'reference', _ref: ref },
    });
    const file = (ref: string) => ({
      _type: 'file',
      asset: { _type: 'reference', _ref: ref },
    });
    const block = (key: string, text: string, href: string) => ({
      _key: key,
      _type: 'block',
      children: [{ _key: `${key}-span`, _type: 'span', text, marks: ['l1'] }],
      markDefs: [{ _key: 'l1', _type: 'link', href }],
    });
    const assets = [
      { property: '$..*', type: 'image' },
      { property: '$..*', type: 'file' },
    ];

    const reimport = async (
      skipFields: { property: string; type?: string }[],
      source: Record<string, unknown>,
      translatedFields: Record<string, unknown>,
      existing: Record<string, unknown>,
      dedupeFields: { property: string; type?: string }[] = []
    ) => {
      vi.spyOn(pluginConfig, 'getIgnoreFields').mockReturnValue([]);
      vi.spyOn(pluginConfig, 'getDedupeFields').mockReturnValue(
        dedupeFields.length ? [{ fields: dedupeFields }] : []
      );
      vi.spyOn(pluginConfig, 'getSkipFields').mockReturnValue(
        skipFields.length ? [{ fields: skipFields }] : []
      );
      const commit = vi.fn().mockResolvedValue({});
      const patch = vi.fn().mockReturnValue({ commit });
      const sourceDocument = { _id: 'doc-1', _type: 'page', ...source };
      await patchI18nDoc(
        'doc-1',
        'drafts.doc-1-fr',
        sourceDocument,
        BaseDocumentMerger.documentLevelMerge(
          translatedFields,
          sourceDocument as unknown as SanityDocument
        ),
        translatedFields,
        { patch } as unknown as SanityClient,
        { _id: 'drafts.doc-1-fr', _type: 'page', ...existing }
      );
      return patch.mock.calls[0]![1].set as Record<string, unknown>;
    };

    const page = {
      source: {
        title: 'Whitepaper',
        heroImage: image('image-en'),
        columns: 2,
        hero: { _type: 'hero', heading: 'Agents', image: image('hero-en') },
        sections: [
          { _key: 'a', _type: 'cta', label: 'Download', asset: file('a-en') },
          { _key: 'b', _type: 'media', image: image('b-en') },
          { _key: 'c', _type: 'cta', label: 'New', asset: file('c-en') },
        ],
      },
      translatedFields: {
        title: 'Livre blanc révisé',
        hero: { _type: 'hero', heading: 'Agents révisés' },
        sections: [
          { _key: 'a', _type: 'cta', label: 'Télécharger' },
          { _key: 'c', _type: 'cta', label: 'Nouveau' },
        ],
      },
      existing: {
        title: 'Livre blanc',
        heroImage: image('image-fr'),
        columns: 3,
        hero: { _type: 'hero', heading: 'Agents', image: image('hero-fr') },
        sections: [
          { _key: 'b', _type: 'media', image: image('b-fr') },
          { _key: 'a', _type: 'cta', label: 'Download', asset: file('a-fr') },
        ],
      },
    };

    test('keeps skipped values the translation has, at any depth', async () => {
      const set = await reimport(
        assets,
        page.source,
        page.translatedFields,
        page.existing
      );

      expect(set.title).toBe('Livre blanc révisé');
      expect(set.heroImage).toEqual(image('image-fr'));
      expect(set.hero).toEqual({
        _type: 'hero',
        heading: 'Agents révisés',
        image: image('hero-fr'),
      });
      expect(set.sections).toEqual([
        { _key: 'a', _type: 'cta', label: 'Télécharger', asset: file('a-fr') },
        { _key: 'b', _type: 'media', image: image('b-fr') },
        { _key: 'c', _type: 'cta', label: 'Nouveau' },
      ]);
    });

    test('keeps skipped values only the translation has', async () => {
      const set = await reimport(
        assets,
        {
          hero: { _type: 'hero', heading: 'Agents' },
          sections: [{ _key: 'a', _type: 'cta', label: 'Download' }],
        },
        {
          hero: { _type: 'hero', heading: 'Agents révisés' },
          sections: [{ _key: 'a', _type: 'cta', label: 'Télécharger' }],
        },
        {
          hero: { _type: 'hero', heading: 'Agents', image: image('hero-fr') },
          sections: [
            { _key: 'a', _type: 'cta', label: 'Download', asset: file('a-fr') },
          ],
        }
      );

      expect(set.hero).toEqual({
        _type: 'hero',
        heading: 'Agents révisés',
        image: image('hero-fr'),
      });
      expect(set.sections).toEqual([
        { _key: 'a', _type: 'cta', label: 'Télécharger', asset: file('a-fr') },
      ]);
    });

    test('keeps a deduped field inside a skipped object', async () => {
      const seo = (slug: string) => ({
        _type: 'seo',
        slug: { _type: 'slug', current: slug },
      });
      const existing = { title: 'Livre blanc', seo: seo('livre-blanc') };

      const set = await reimport(
        [{ property: '$.seo' }],
        { title: 'Whitepaper', seo: seo('whitepaper') },
        { title: 'Livre blanc révisé' },
        existing,
        [{ property: '$..slug', type: 'slug' }]
      );

      expect(set.seo).toEqual(seo('livre-blanc'));
      expect(existing.seo).toEqual(seo('livre-blanc'));
    });

    test('keeps a skipped entry of an array without keys', async () => {
      const set = await reimport(
        [{ property: '$.tags[0]' }],
        { tags: ['one', 'two'] },
        { tags: ['un', 'deux'] },
        { tags: ['manuel', 'ancien'] }
      );

      expect(set.tags).toEqual(['manuel', 'deux']);
    });

    test('applies a positional rule to the reordered source', async () => {
      const card = (key: string, title: string) => ({
        _key: key,
        _type: 'card',
        title,
      });

      const set = await reimport(
        [{ property: '$.cards[0].title' }],
        { cards: [card('b', 'B'), card('a', 'A')] },
        { cards: [card('b', 'B nouveau'), card('a', 'A nouveau')] },
        { cards: [card('a', 'A ancien'), card('b', 'B ancien')] }
      );

      expect(set.cards).toEqual([
        card('b', 'B ancien'),
        card('a', 'A nouveau'),
      ]);
    });

    test('does not restore a field outside a positional rule', async () => {
      const set = await reimport(
        [{ property: '$.cards[0].title' }],
        {
          cards: [
            { _key: 'b', _type: 'card', title: 'B' },
            { _key: 'a', _type: 'card' },
          ],
        },
        { cards: [{ _key: 'b', _type: 'card', title: 'B nouveau' }] },
        {
          cards: [
            { _key: 'a', _type: 'card', title: 'A ancien' },
            { _key: 'b', _type: 'card', title: 'B ancien' },
          ],
        }
      );

      expect(set.cards).toEqual([
        { _key: 'b', _type: 'card', title: 'B ancien' },
        { _key: 'a', _type: 'card' },
      ]);
    });

    test('copies fields that are not skipped from the source', async () => {
      const set = await reimport(
        assets,
        page.source,
        page.translatedFields,
        page.existing
      );

      expect(set.columns).toBe(2);
    });

    test('copies everything from the source without skipFields', async () => {
      const set = await reimport(
        [],
        page.source,
        page.translatedFields,
        page.existing
      );

      expect(set.heroImage).toEqual(image('image-en'));
      expect(set.hero).toMatchObject({ image: image('hero-en') });
    });

    test('keeps skipped link targets in translated rich text', async () => {
      const set = await reimport(
        [{ property: '$..markDefs[*]', type: 'link' }],
        { body: [block('p1', 'Read more', '/en/report.pdf')] },
        { body: [block('p1', 'En savoir plus', '/en/report.pdf')] },
        { body: [block('p1', 'Lire la suite', '/fr/rapport.pdf')] }
      );

      expect(set.body).toEqual([
        block('p1', 'En savoir plus', '/fr/rapport.pdf'),
      ]);
    });
  });

  describe('ignoreFields and preserveFields on re-import', () => {
    const asset = (ref: string) => ({ _type: 'reference', _ref: ref });
    const media = (key: string, caption: string, ref?: string) => ({
      _key: key,
      _type: 'media',
      caption,
      ...(ref ? { image: { _type: 'mediaImage', asset: asset(ref) } } : {}),
    });
    const assets = [{ fields: [{ property: '$..asset', type: 'reference' }] }];
    const source = {
      _id: 'doc-1',
      _type: 'page',
      title: 'Whitepaper',
      sku: 'EN-2',
      hero: { _type: 'mediaImage', alt: 'Agents', asset: asset('hero-en') },
      sections: [media('a', 'One', 'a-en'), media('b', 'Two', 'b-en')],
    };
    const translatedFields = {
      title: 'Livre blanc révisé',
      hero: { _type: 'mediaImage', alt: 'Agents révisés' },
      sections: [
        {
          _key: 'a',
          _type: 'media',
          caption: 'Un',
          image: { _type: 'mediaImage' },
        },
        {
          _key: 'b',
          _type: 'media',
          caption: 'Deux',
          image: { _type: 'mediaImage' },
        },
      ],
    };
    const existing = {
      _id: 'drafts.doc-1-fr',
      _type: 'page',
      title: 'Livre blanc',
      sku: 'FR-1',
      hero: { _type: 'mediaImage', alt: 'Agents', asset: asset('hero-fr') },
      sections: [media('c', 'Extra', 'c-fr'), media('a', 'Un', 'a-fr')],
    };

    const reimport = async (
      ignoreFields: { fields: { property: string; type?: string }[] }[],
      preserveFields: { fields: { property: string; type?: string }[] }[]
    ) => {
      vi.spyOn(pluginConfig, 'getIgnoreFields').mockReturnValue(ignoreFields);
      vi.spyOn(pluginConfig, 'getPreserveFields').mockReturnValue(
        preserveFields
      );
      vi.spyOn(pluginConfig, 'getSkipFields').mockReturnValue([]);
      vi.spyOn(pluginConfig, 'getDedupeFields').mockReturnValue([]);
      const commit = vi.fn().mockResolvedValue({});
      const patch = vi.fn().mockReturnValue({ commit });
      const snapshot = structuredClone(existing);
      await patchI18nDoc(
        'doc-1',
        'drafts.doc-1-fr',
        source,
        BaseDocumentMerger.documentLevelMerge(
          translatedFields,
          source as unknown as SanityDocument
        ),
        translatedFields,
        { patch } as unknown as SanityClient,
        existing
      );
      expect(existing).toEqual(snapshot);
      return patch.mock.calls[0]![1].set as Record<string, unknown>;
    };

    test('ignoreFields leaves the values the translation already has', async () => {
      const set = await reimport(
        [...assets, { fields: [{ property: '$.sku' }] }],
        []
      );

      expect(set.title).toBe('Livre blanc révisé');
      expect(set.sku).toBe('FR-1');
      expect(set.hero).toEqual({
        _type: 'mediaImage',
        alt: 'Agents révisés',
        asset: asset('hero-fr'),
      });
      expect(set.sections).toEqual([
        media('a', 'Un', 'a-fr'),
        media('b', 'Deux', 'b-en'),
      ]);
    });

    test('preserveFields always copies the source value', async () => {
      const set = await reimport(
        [],
        [...assets, { fields: [{ property: '$.sku' }] }]
      );

      expect(set.title).toBe('Livre blanc révisé');
      expect(set.sku).toBe('EN-2');
      expect(set.hero).toEqual({
        _type: 'mediaImage',
        alt: 'Agents révisés',
        asset: asset('hero-en'),
      });
      expect(set.sections).toEqual([
        media('a', 'Un', 'a-en'),
        media('b', 'Deux', 'b-en'),
      ]);
    });
  });

  test('keeps the translation locale when languageField is custom', async () => {
    vi.spyOn(pluginConfig, 'getIgnoreFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getSkipFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getDedupeFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getLanguageField').mockReturnValue('locale');

    const commit = vi.fn().mockResolvedValue({});
    const patch = vi.fn().mockReturnValue({ commit });
    const client = { patch } as unknown as SanityClient;

    await patchI18nDoc(
      'doc-1',
      'drafts.doc-1-es',
      { _id: 'doc-1', _type: 'article', locale: 'en', title: 'About' },
      { _id: 'doc-1', _type: 'article', locale: 'en', title: 'Acerca de' },
      { title: 'Acerca de' },
      client,
      {
        _id: 'drafts.doc-1-es',
        _type: 'article',
        locale: 'es',
        title: 'Acerca de',
      }
    );

    const call = patch.mock.calls[0];
    assert(call);
    const [, { set }] = call;
    expect(set).toMatchObject({ title: 'Acerca de' });
    expect(set).not.toHaveProperty('locale');
  });

  test('seeds a draft instead of writing to a published translation', async () => {
    vi.spyOn(pluginConfig, 'getIgnoreFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getSkipFields').mockReturnValue([]);
    vi.spyOn(pluginConfig, 'getDedupeFields').mockReturnValue([]);

    const commit = vi.fn().mockResolvedValue({});
    const transactionPatch = vi.fn().mockReturnThis();
    const createIfNotExists = vi.fn().mockReturnThis();
    const transaction = { createIfNotExists, patch: transactionPatch, commit };
    const directPatch = vi.fn();
    const client = {
      transaction: () => transaction,
      patch: directPatch,
    } as unknown as SanityClient;

    const publishedTranslation = {
      _id: 'doc-1-de',
      _type: 'article',
      title: 'Alte Übersetzung',
    };

    await patchI18nDoc(
      'doc-1',
      'doc-1-de',
      { _id: 'doc-1', _type: 'article', title: 'About' },
      { _id: 'doc-1', _type: 'article', title: 'Über uns' },
      { title: 'Über uns' },
      client,
      publishedTranslation
    );

    // The live document must not be touched.
    expect(directPatch).not.toHaveBeenCalled();

    expect(createIfNotExists).toHaveBeenCalledWith({
      ...publishedTranslation,
      _id: 'drafts.doc-1-de',
    });
    expect(transactionPatch).toHaveBeenCalledWith(
      'drafts.doc-1-de',
      expect.any(Function)
    );

    // The patch builder should set the translated fields on the draft.
    const set = vi.fn().mockReturnThis();
    transactionPatch.mock.calls[0]![1]({ set });
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Über uns' })
    );
    expect(commit).toHaveBeenCalled();
  });
});
