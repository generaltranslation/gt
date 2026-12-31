import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeSvelteSource } from '@generaltranslation/svelte-extractor';
import { flushSync, hydrate, mount, unmount } from 'svelte';
import { parse } from 'svelte/compiler';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Content } from '@generaltranslation/format';
import { hashSource } from 'generaltranslation/id';
import { getGT, getLocale, setLocale } from '../src';
import MountLocale from './fixtures/MountLocale.svelte';
import SiblingProviders from './fixtures/SiblingProviders.svelte';
import Harness from './fixtures/Harness.svelte';
import Whitespace from './fixtures/Whitespace.svelte';
import { setupGT, withoutComments } from './helpers';
import { createServerRenderer, type ServerRenderer } from './ssr';

/** A catalog whose translations are each `<T>`'s own serialized source. */
function identityCatalog(): Record<string, Content> {
  const path = join(process.cwd(), '__tests__/fixtures/Whitespace.svelte');
  const { translations } = analyzeSvelteSource(readFileSync(path, 'utf8'), {
    parse,
  });
  return Object.fromEntries(
    translations.map(({ hash, source }) => [hash, source as Content])
  );
}

let server: ServerRenderer;
const renderOnServer = (
  props: Record<string, unknown>,
  fixture = 'Whitespace.svelte'
) => server.render(fixture, props);
beforeAll(async () => {
  server = await createServerRenderer();
});
afterAll(() => server?.close());

/**
 * Parses HTML as the browser does, which turns carriage returns into line
 * feeds and drops a line feed that opens a `<pre>`.
 */
function parseHtml(html: string): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element;
}

/** The text of each case's `<div>`. */
function caseTexts(root: HTMLElement): (string | null)[] {
  return [...root.querySelectorAll(':scope > div')].map(
    (element) => element.textContent
  );
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('exposes the hydrated root to child onMount callbacks until teardown', async () => {
  setupGT();
  const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  const props = { locale: 'fr', translations: { [hash]: 'Enregistré' } };
  const target = parseHtml(await server.render('MountLocale.svelte', props));
  const report = vi.fn(async (local: string) => {
    const global = getLocale();
    const [t] = await Promise.all([getGT(), setLocale('fr')]);
    return { local, global, text: t`Saved` };
  });
  const component = hydrate(Harness, {
    target,
    props: { component: MountLocale, ...props, props: { report } },
  });
  try {
    flushSync();
    await expect(report.mock.results[0]?.value).resolves.toEqual({
      local: 'fr',
      global: 'fr',
      text: 'Enregistré',
    });
  } finally {
    await unmount(component);
  }
  expect(getLocale()).toBe('en');
});

it('hydrates each sibling from its own snapshot even when the cache is warm', async () => {
  setupGT();
  const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  const props = {
    locale: 'en',
    props: { translations: { [hash]: 'Enregistré' } },
  };
  const html = await server.render('SiblingProviders.svelte', props);
  const target = parseHtml(html);
  const labels = () =>
    Array.from(
      target.querySelectorAll('.msg'),
      (element) => element.textContent
    );
  expect(labels()).toEqual(['Enregistré', 'Saved']);
  const warn = vi.spyOn(console, 'warn');
  const component = hydrate(Harness, {
    target,
    props: { component: SiblingProviders, ...props },
  });
  cleanup = () => unmount(component);
  flushSync();
  expect(warn).not.toHaveBeenCalled();
  expect(labels()).toEqual(['Enregistré', 'Saved']);
});

describe.each([
  ['the source', () => ({ locale: 'en' })],
  [
    'an unchanged translation',
    () => ({ locale: 'fr', translations: identityCatalog() }),
  ],
])('<T> whitespace in the browser: %s', (_label, props) => {
  it('mounts with the same HTML as the server render', async () => {
    setupGT();
    const html = withoutComments(await renderOnServer(props()));
    const target = document.createElement('div');
    document.body.appendChild(target);
    const component = mount(Harness, {
      target,
      props: { component: Whitespace, ...props() } as never,
    });
    cleanup = () => unmount(component);
    flushSync();
    expect(withoutComments(target.innerHTML)).toBe(
      withoutComments(parseHtml(html).innerHTML)
    );
  });

  it('hydrates the server render without a mismatch', async () => {
    setupGT();
    const html = await renderOnServer(props());
    const warn = vi.spyOn(console, 'warn');
    const target = document.createElement('div');
    target.innerHTML = html;
    document.body.appendChild(target);
    const component = hydrate(Harness, {
      target,
      props: { component: Whitespace, ...props() } as never,
    });
    cleanup = () => unmount(component);
    flushSync();
    expect(warn).not.toHaveBeenCalled();
    expect(withoutComments(target.innerHTML)).toBe(
      withoutComments(parseHtml(html).innerHTML)
    );
  });
});

describe('<T> whitespace with the preserveWhitespace compiler option', () => {
  let preserving: ServerRenderer;
  beforeAll(async () => {
    preserving = await createServerRenderer({ preserveWhitespace: true });
  });
  afterAll(() => preserving?.close());

  it('renders an unchanged translation like the source', async () => {
    setupGT();
    const source = caseTexts(
      parseHtml(await preserving.render('Whitespace.svelte', { locale: 'en' }))
    );
    expect(source).toHaveLength(28);
    const translated = caseTexts(
      parseHtml(
        await preserving.render('Whitespace.svelte', {
          locale: 'fr',
          translations: identityCatalog(),
        })
      )
    );
    expect(translated).toEqual(source);
  });
});

describe('<T> whitespace in the DOM', () => {
  it('gives the source and an unchanged translation the text of the same markup outside <T>', async () => {
    setupGT();
    const expected = caseTexts(
      parseHtml(
        await renderOnServer({ locale: 'en' }, 'WhitespacePlain.svelte')
      )
    );
    expect(expected).toHaveLength(28);
    for (const props of [
      { locale: 'en' },
      { locale: 'fr', translations: identityCatalog() },
    ]) {
      expect(caseTexts(parseHtml(await renderOnServer(props)))).toEqual(
        expected
      );
      const target = document.createElement('div');
      document.body.appendChild(target);
      const component = mount(Harness, {
        target,
        props: { component: Whitespace, ...props } as never,
      });
      flushSync();
      expect(caseTexts(target)).toEqual(expected);
      unmount(component);
      target.remove();
    }
  });
});
