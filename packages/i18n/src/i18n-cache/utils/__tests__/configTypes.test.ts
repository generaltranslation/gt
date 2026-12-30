import {
  defaultCacheUrl,
  defaultRuntimeApiUrl,
} from 'generaltranslation/internal';
import { describe, expect, it } from 'vitest';
import { getLoadTranslationsType } from '../getLoadTranslationsType';
import { getTranslationApiType } from '../getTranslationApiType';

describe('getLoadTranslationsType', () => {
  it.each([
    [
      'uses a custom loader when loadTranslations is provided',
      { loadTranslations: async () => ({}), projectId: 'test-project' },
      'custom',
    ],
    [
      'uses the GT remote store when only a projectId is provided',
      { projectId: 'test-project' },
      'gt-remote',
    ],
    [
      'uses the GT remote store when the default cacheUrl is set explicitly',
      { projectId: 'test-project', cacheUrl: defaultCacheUrl },
      'gt-remote',
    ],
    [
      'uses a remote store when a custom cacheUrl is provided',
      { projectId: 'test-project', cacheUrl: 'https://example.com' },
      'remote',
    ],
    [
      'uses a remote store when a cacheUrl is provided without a projectId',
      { cacheUrl: 'https://example.com' },
      'remote',
    ],
    [
      'uses a remote store when the default cacheUrl is set without a projectId',
      { cacheUrl: defaultCacheUrl },
      'remote',
    ],
    [
      'disables loading when cacheUrl is null',
      { projectId: 'test-project', cacheUrl: null },
      'disabled',
    ],
    ['disables loading when nothing is configured', {}, 'disabled'],
  ])('%s', (_description, config, expected) => {
    expect(getLoadTranslationsType(config)).toBe(expected);
  });
});

describe('getTranslationApiType', () => {
  it.each([
    [
      'disables runtime translation for the default URL without credentials',
      { runtimeUrl: defaultRuntimeApiUrl },
      'disabled',
    ],
    [
      'uses the GT runtime API when default URL credentials are present',
      {
        projectId: 'test-project',
        apiKey: 'test-key',
        runtimeUrl: defaultRuntimeApiUrl,
      },
      'gt',
    ],
    [
      'uses custom runtime APIs without requiring GT credentials',
      { runtimeUrl: 'https://runtime.example.com' },
      'custom',
    ],
  ])('%s', (_, params, expected) => {
    expect(getTranslationApiType(params)).toBe(expected);
  });
});
