import React, { Suspense, use } from 'react';
import { Writable } from 'node:stream';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initializeI18nConfig,
  ReactI18nCache,
  setReactI18nCache,
} from '@generaltranslation/react-core/pure';
import { T } from '@generaltranslation/react-core/components';
import { ServerGTProvider } from '../ServerGTProvider';

function resetGTGlobals() {
  const registry = Reflect.get(globalThis, '__generaltranslation');
  // Preserve the React context captured when InternalGTProvider was imported.
  if (registry) Reflect.deleteProperty(registry, 'i18n');
}

describe('ServerGTProvider dev hot reload', () => {
  beforeEach(resetGTGlobals);
  afterEach(() => {
    resetGTGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('requests a missing translation while rendering on the server', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const config = {
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      projectId: 'project-id',
      apiKey: 'api-key',
    };
    initializeI18nConfig(config);
    const cache = new ReactI18nCache(config);
    const lookupTranslationWithFallback = vi
      .spyOn(cache, 'lookupTranslationWithFallback')
      .mockResolvedValue(undefined);
    setReactI18nCache(cache);

    renderToStaticMarkup(
      <ServerGTProvider locale='fr' translations={{}}>
        <T>Hello</T>
      </ServerGTProvider>
    );

    expect(lookupTranslationWithFallback).toHaveBeenCalledWith(
      'fr',
      'Hello',
      expect.objectContaining({ $format: 'JSX' })
    );
  });

  it('keeps a partial provider’s later boundaries to what it holds, though a miss it translates is in the cache', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const config = {
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      projectId: 'project-id',
      apiKey: 'api-key',
    };
    initializeI18nConfig(config);
    const cache = new ReactI18nCache(config);
    const lookupTranslationWithFallback = vi
      .spyOn(cache, 'lookupTranslationWithFallback')
      .mockResolvedValue(undefined);
    vi.spyOn(cache, 'lookupTranslation').mockReturnValue('Bonjour');
    setReactI18nCache(cache);
    let release!: () => void;
    const later = new Promise<void>((resolve) => (release = resolve));
    function Later() {
      use(later);
      return <T>Hello</T>;
    }

    const html = await new Promise<string>((resolve, reject) => {
      let written = '';
      const { pipe } = renderToPipeableStream(
        <ServerGTProvider
          locale='fr'
          translations={{ fr: {} }}
          _partialTranslations
        >
          <T>Hello</T>
          <Suspense fallback={null}>
            <Later />
          </Suspense>
        </ServerGTProvider>,
        {
          onShellReady() {
            pipe(
              new Writable({
                write(chunk, _encoding, done) {
                  written += chunk;
                  done();
                },
                final(done) {
                  resolve(written);
                  done();
                },
              })
            );
            // The shell's translation has finished before the later boundary renders.
            setTimeout(release, 0);
          },
          onError: reject,
        }
      );
    });

    expect(html).not.toContain('Bonjour');
    expect(lookupTranslationWithFallback).toHaveBeenCalledWith(
      'fr',
      'Hello',
      expect.objectContaining({ $format: 'JSX' })
    );
  });
});
