import { afterEach, describe, expect, it, vi } from 'vitest';
import { sourceOnlyI18nStore } from '../../i18n-store/I18nStore';
import {
  onCurrentMessagesChange,
  publishConditions,
  readPublishedConditions,
} from '../publishedConditions';

describe('publishConditions()', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('publishes and tells its listeners where there is no queueMicrotask', async () => {
    // An older browser. React's own test queue needs it, so this cannot go through a provider.
    vi.stubGlobal('queueMicrotask', undefined);
    const heard = vi.fn();
    const stop = onCurrentMessagesChange(heard);
    const conditions = {
      locale: 'de',
      enableI18n: true,
      translations: {},
      i18nStore: sourceOnlyI18nStore,
    };

    const release = publishConditions(conditions);
    await Promise.resolve();

    expect(readPublishedConditions()).toBe(conditions);
    expect(heard).toHaveBeenCalledTimes(1);
    release();
    stop();
  });

  it('tells each listener once of a change of locale during which one starts listening again', async () => {
    const releaseGerman = publishConditions({
      locale: 'de',
      enableI18n: true,
      translations: {},
      i18nStore: sourceOnlyI18nStore,
    });
    await Promise.resolve();
    const heard: unknown[] = [];
    const heardByOther: unknown[] = [];
    let stop = () => {};
    const listen = () => {
      stop = onCurrentMessagesChange(() => {
        heard.push(readPublishedConditions()?.locale);
        // As a widget does that listens again each time it is rebuilt.
        stop();
        if (heard.length < 5) listen();
      });
    };
    listen();
    const stopOther = onCurrentMessagesChange(() =>
      heardByOther.push(readPublishedConditions()?.locale)
    );

    // A change of locale releases one set of conditions and publishes the next in the same commit.
    releaseGerman();
    const release = publishConditions({
      locale: 'fr',
      enableI18n: true,
      translations: {},
      i18nStore: sourceOnlyI18nStore,
    });
    await Promise.resolve();
    stop();
    stopOther();
    release();
    await Promise.resolve();

    expect(heard).toEqual(['fr']);
    expect(heardByOther).toEqual(['fr']);
  });

  it('keeps a function listening when another registration of it stops', async () => {
    const heard = vi.fn();
    const stopFirst = onCurrentMessagesChange(heard);
    const stopSecond = onCurrentMessagesChange(heard);
    stopFirst();

    const release = publishConditions({
      locale: 'fr',
      enableI18n: true,
      translations: {},
      i18nStore: sourceOnlyI18nStore,
    });
    await Promise.resolve();
    stopSecond();
    release();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('tells a listener that started listening between a publish and its release', async () => {
    const release = publishConditions({
      locale: 'fr',
      enableI18n: true,
      translations: {},
      i18nStore: sourceOnlyI18nStore,
    });
    let shown = readPublishedConditions()?.locale;
    const stop = onCurrentMessagesChange(() => {
      shown = readPublishedConditions()?.locale;
    });
    release();
    await Promise.resolve();
    stop();

    expect(shown).toBeUndefined();
  });
});
