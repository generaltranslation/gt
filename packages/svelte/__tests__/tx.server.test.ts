import { render } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import {
  getGT,
  getLocale,
  getMessages,
  loadTranslations,
  msg,
  tx,
} from '../src';
import Harness from './fixtures/Harness.svelte';
import Strings from './fixtures/Strings.svelte';
import {
  hello,
  setupGT,
  setupRuntimeTranslation,
  translateMessage,
  withoutComments,
} from './helpers';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps concurrent server getters bound to the requested locales', async () => {
  const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  setupGT({ fr: { [hash]: 'Enregistré' }, de: { [hash]: 'Gespeichert' } });
  const [t, m] = await Promise.all([getGT('fr'), getMessages('de')]);
  expect(t`Saved`).toBe('Enregistré');
  expect(m(msg`Saved`)).toBe('Gespeichert');
  expect(getLocale()).toBe('en');
});

describe('tx', () => {
  it('translates a tree at runtime in production without sending its values', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const requests = setupRuntimeTranslation(translateMessage);
    expect(
      await tx({
        locale: 'fr',
        context: 'greeting',
      })`Hello, ${{ name: 'Ada' }}!`
    ).toBe('[fr] Hello, Ada!');
    expect(requests).toMatchObject([
      {
        source: hello,
        metadata: { dataFormat: 'MESSAGE_TREE', context: 'greeting' },
      },
    ]);
  });

  it('returns the source for the default or an unsupported locale without a request', async () => {
    const requests = setupRuntimeTranslation(translateMessage);
    expect(await tx`Saved`).toBe('Saved');
    expect(await tx({ locale: 'de' })`Saved`).toBe('Saved');
    expect(requests).toEqual([]);
  });

  it('leaves the server render to the translations loaded before it', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    setupRuntimeTranslation(translateMessage);
    const gt = await loadTranslations('fr');
    await tx({ locale: 'fr' })`Saved`;
    expect(
      withoutComments(
        render(Harness, { props: { component: Strings, ...gt } }).body
      )
    ).toContain('<p class="msg">Saved</p>');
  });
});
