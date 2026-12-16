import { describe, expect, it, vi } from 'vitest';
import { renderToReadableStream } from 'react-dom/server';
import { hashSource } from 'generaltranslation/id';
import {
  GTSegment,
  InternalGTProvider,
} from '@generaltranslation/react-core/components';
import { useGT } from '@generaltranslation/react-core/hooks';
import {
  initializeI18nConfig,
  I18nStore,
  ReactI18nCache,
  setReactI18nCache,
} from '@generaltranslation/react-core/pure';
import { ServerLazyTranslations } from '../ServerLazyTranslations';

describe('client component SSR with lazy translations', () => {
  it('skips server loads for a configured variant of the source locale', async () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en-US'] });
    const loadTranslations = vi.fn(async () => {
      throw new Error('unexpected load');
    });
    setReactI18nCache(new ReactI18nCache({ loadTranslations }));
    function Copy() {
      const t = useGT();
      return t`Open`;
    }
    const stream = await renderToReadableStream(
      <InternalGTProvider
        locale='en-US'
        translations={{ 'en-US': {} }}
        setLocale={vi.fn()}
        i18nStore={new I18nStore()}
      >
        <ServerLazyTranslations>
          <Copy />
        </ServerLazyTranslations>
      </InternalGTProvider>
    );
    expect(await new Response(stream).text()).toBe('Open');
    expect(loadTranslations).not.toHaveBeenCalled();
  });
  it.each([0, 60_000])(
    'uses the loaded table through Suspense retries with a TTL of %i',
    async (cacheExpiryTime) => {
      initializeI18nConfig({ defaultLocale: 'en', locales: ['fr'] });
      const hash = (source: string) =>
        hashSource({ source, dataFormat: 'MESSAGE_TREE' });
      const loadTranslations = vi.fn(async () => ({
        [hash('Open')]: 'Ouvrir',
        [hash('Save')]: 'Enregistrer',
      }));
      const cache = new ReactI18nCache({ cacheExpiryTime, loadTranslations });
      const complete = vi.spyOn(cache, 'loadCompleteTranslations');
      setReactI18nCache(cache);
      cache.updateTranslations({ fr: { [hash('Open')]: 'stale' } });
      function Actions() {
        const t = useGT();
        return [t`Open`, t`Save`].join(' ');
      }
      async function render() {
        const stream = await renderToReadableStream(
          <InternalGTProvider
            locale='fr'
            translations={{ fr: { [hash('Save')]: 'Provider' } }}
            setLocale={vi.fn()}
            i18nStore={new I18nStore()}
          >
            <ServerLazyTranslations>
              <GTSegment
                locale='fr'
                translations={{ [hash('Save')]: 'Sauver' }}
              >
                <b>
                  <Actions />
                </b>
              </GTSegment>
            </ServerLazyTranslations>
            <ServerLazyTranslations>
              <span>
                <b>
                  <Actions />
                </b>
              </span>
            </ServerLazyTranslations>
          </InternalGTProvider>
        );
        return new Response(stream).text();
      }
      expect(await render()).toBe(
        '<b>Ouvrir Sauver</b><span><b>Ouvrir Provider</b></span>'
      );
      expect(complete).toHaveBeenCalledTimes(1);
      expect(loadTranslations).toHaveBeenCalledTimes(1);
      loadTranslations.mockResolvedValue({
        [hash('Open')]: 'Nouveau',
        [hash('Save')]: 'Enregistrer',
      });
      expect(await render()).toBe(
        cacheExpiryTime === 0
          ? '<b>Nouveau Sauver</b><span><b>Nouveau Provider</b></span>'
          : '<b>Ouvrir Sauver</b><span><b>Ouvrir Provider</b></span>'
      );
      expect(loadTranslations).toHaveBeenCalledTimes(
        cacheExpiryTime === 0 ? 2 : 1
      );
    }
  );
});
