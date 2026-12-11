import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pluginConfig } from '../../adapter/core';
import { findTranslatedDocumentForLocale } from '../findDocuments';
import {
  createGroqClient,
  metadataDoc,
} from '../../utils/__tests__/groqClient';

const dataset = [
  { _id: 'page-fr', _type: 'page', language: 'fr' },
  { _id: 'page-de', _type: 'page', language: 'de' },
  // Marked group: fr original with a de translation.
  metadataDoc(
    'm',
    [
      ['fr', 'page-fr'],
      ['de', 'page-de'],
    ],
    { gtSourceLanguage: 'fr' }
  ),
];

beforeEach(() => {
  vi.spyOn(pluginConfig, 'getSourceLocale').mockReturnValue('en');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('findTranslatedDocumentForLocale', () => {
  test('finds a translation of a non-default original through its marker', async () => {
    vi.spyOn(pluginConfig, 'getAllowNonDefaultSourceLocales').mockReturnValue(
      true
    );
    const { client } = createGroqClient(dataset);

    expect(
      await findTranslatedDocumentForLocale('page-fr', 'de', client, 'fr')
    ).toMatchObject({ _id: 'page-de' });
  });

  test('without allowNonDefaultSourceLocales, ignores the marker', async () => {
    vi.spyOn(pluginConfig, 'getAllowNonDefaultSourceLocales').mockReturnValue(
      false
    );
    const { client } = createGroqClient(dataset);

    expect(
      await findTranslatedDocumentForLocale('page-fr', 'de', client, 'fr')
    ).toBeNull();
  });

  test('without allowNonDefaultSourceLocales, finds the translation in the requested locale', async () => {
    vi.spyOn(pluginConfig, 'getAllowNonDefaultSourceLocales').mockReturnValue(
      false
    );
    const { client } = createGroqClient([
      { _id: 'page', _type: 'page', language: 'en' },
      { _id: 'page-fr', _type: 'page', language: 'fr' },
      { _id: 'page-de', _type: 'page', language: 'de' },
      metadataDoc('m-page', [
        ['en', 'page'],
        ['fr', 'page-fr'],
        ['de', 'page-de'],
      ]),
    ]);

    expect(
      await findTranslatedDocumentForLocale('page', 'fr', client)
    ).toMatchObject({ _id: 'page-fr' });
  });
});
