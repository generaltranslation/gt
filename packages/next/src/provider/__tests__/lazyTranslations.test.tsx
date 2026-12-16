import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { hashSource } from 'generaltranslation/id';
import {
  GTSegment,
  InternalGTProvider,
} from '@generaltranslation/react-core/components';
import { derive, msg } from 'gt-i18n';
import { useGT, useMessages } from '@generaltranslation/react-core/hooks';
import {
  initializeI18nConfig,
  I18nStore,
} from '@generaltranslation/react-core/pure';
import { GTLazyTranslations, useGTImport } from '../GTLazyTranslations';
import { createLazyTranslations } from '../lazyTranslations';

describe('lazy translations', () => {
  it('publishes to captured translators on a miss, preserving segment overrides and sibling isolation', async () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['fr'] });
    const hash = (source: string) =>
      hashSource({ source, dataFormat: 'MESSAGE_TREE' });
    const deferred = msg`Cancel`;
    const manifest = {
      panel: ['Open', 'Save', 'Read more', 'Read less'].map(hash),
      shared: [hash('Cancel')],
    };
    const catalog: Record<string, string> = {
      [hash('Open')]: 'Ouvrir',
      [hash('Save')]: 'Enregistrer',
      [hash('Read more')]: 'Lire plus',
      [hash('Read less')]: 'Lire moins',
      [hash('Cancel')]: 'Annuler',
    };
    // The manifest and the catalog use the same five source messages.
    const pack = Object.fromEntries(
      [...manifest.panel, ...manifest.shared].map((key) => [key, catalog[key]!])
    );

    const actions: Array<{
      read: () => string;
      join: ReturnType<typeof useGTImport>;
    }> = [];
    function Actions() {
      const t = useGT();
      const m = useMessages();
      const read = (value: 'more' | 'less') => t`Read ${derive(value)}`;
      actions.push({
        read: () =>
          [t`Open`, t`Save`, m(deferred), read('more'), read('less')].join(' '),
        join: useGTImport(),
      });
      return null;
    }
    renderToStaticMarkup(
      <InternalGTProvider
        locale='fr'
        translations={{ fr: {} }}
        setLocale={vi.fn()}
        i18nStore={new I18nStore()}
      >
        <GTLazyTranslations>
          <GTSegment locale='fr' translations={{ [hash('Save')]: 'Sauver' }}>
            <Actions />
          </GTSegment>
        </GTLazyTranslations>
        <GTLazyTranslations>
          <Actions />
        </GTLazyTranslations>
      </InternalGTProvider>
    );
    // Both sibling actions ran synchronously during the static render.
    const [first, second] = actions;
    expect(first!.read()).toBe('Open Sauver Cancel Read more Read less');
    const read = await first!.join(
      Promise.resolve(first!.read),
      async () => pack
    );
    expect(read()).toBe('Ouvrir Sauver Annuler Lire plus Lire moins');
    expect(second!.read()).toBe('Open Save Cancel Read more Read less');
  });

  it('joins concurrent imports, publishes once and retries a failed pack', async () => {
    const store = createLazyTranslations('ja', undefined, true);
    const notify = vi.fn();
    const unsubscribe = store.subscribe(notify);
    const load = vi
      .fn(async (_locale: string) => ({ open: '開く' }))
      .mockRejectedValueOnce(new Error('offline'));
    await expect(store.join(Promise.resolve('a'), load)).rejects.toThrow(
      'offline'
    );
    expect(store.getVersion()).toBe(0);
    const pending = Promise.withResolvers<string>();
    const first = store.join(pending.promise, load);
    const second = store.join(Promise.resolve('b'), load);
    expect(await second).toBe('b');
    expect(store.snapshot.ja).toEqual({ open: '開く' });
    pending.resolve('a');
    expect(await first).toBe('a');
    expect(load.mock.calls).toEqual([['ja'], ['ja']]);
    expect(notify).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('skips browser assets on the server and in the source locale', async () => {
    const load = vi.fn(async () => ({}));
    for (const store of [
      createLazyTranslations('fr', { save: 'Sauver' }, true),
      createLazyTranslations('en', undefined, false),
    ]) {
      expect(await store.join(Promise.resolve(42), load)).toBe(42);
    }
    expect(load).not.toHaveBeenCalled();
  });
});
