import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeSvelteSource } from '@generaltranslation/svelte-extractor';
import { parse } from 'svelte/compiler';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Content, JsxElement } from '@generaltranslation/format';
import BarePlural from './fixtures/BarePlural.svelte';
import ExactPluralBranch from './fixtures/ExactPluralBranch.svelte';
import Harness from './fixtures/Harness.svelte';
import NestedPluralForms from './fixtures/NestedPluralForms.svelte';
import Places from './fixtures/Places.svelte';
import { initializeGT } from '../src/runtime/config';
import { hashOf, setupGT, withoutComments } from './helpers';

const analyze = (fixture: string) => {
  const [translation] = analyzeSvelteSource(
    readFileSync(join(process.cwd(), '__tests__/fixtures', fixture), 'utf8'),
    { parse }
  ).translations;
  if (!translation) throw new Error(`${fixture} has no <T>`);
  return translation;
};

const { hash, source } = analyze('NestedPluralForms.svelte');

/** Rendered body with Svelte's hydration comments removed. */
function html(props: Record<string, unknown>): string {
  return withoutComments(
    render(Harness, { props: props as never }).body
  ).trim();
}

describe('plural forms a translation leaves out', () => {
  beforeEach(() => setupGT());

  it('render a translated form with its same-named source form', () => {
    // Keep only "other": its nested plural uses snippets, unlike the one
    // in the source "one" form, which uses string forms.
    const plural = source as JsxElement;
    const branches = plural.d!.b as Record<string, Content>;
    const translation = {
      ...plural,
      d: { ...plural.d, b: { other: branches.other } },
    } as Content;
    expect(
      html({
        component: NestedPluralForms,
        props: { n: 1, m: 1 },
        locale: 'fr',
        translations: { [hash]: translation },
      })
    ).toBe('<p>Many <b>x</b></p>');
  });

  it('render a translated form the source lacks with the source other form', () => {
    // French has no =0 form and counts 0 as "one", which the source lacks.
    const exact = analyze('ExactPluralBranch.svelte');
    const plural = exact.source as JsxElement;
    const { other } = plural.d!.b as Record<string, Content>;
    const translation = {
      ...plural,
      d: { ...plural.d, b: { one: other, other } },
    } as Content;
    expect(
      html({
        component: ExactPluralBranch,
        props: { n: 0 },
        locale: 'fr',
        translations: { [exact.hash]: translation },
      })
    ).toBe('<p><b>Items</b></p>');
  });
});

describe('an <Ordinal>', () => {
  beforeEach(() => setupGT());

  const places = (n: number, locale = 'en', translations = {}) =>
    html({ component: Places, props: { n }, locale, translations });

  it('selects with English ordinal rules, inside <T> and outside it', () => {
    const numbers = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111];
    expect(
      numbers.map((n) => /<p class="rich">(.*?)<\/p>/.exec(places(n))?.[1])
    ).toEqual(
      '1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 101st 111th'.split(' ')
    );
    expect(
      [1, 2, 3, 4, 21].map(
        (n) => /<p class="bare">(.*?)<\/p>/.exec(places(n))?.[1]
      )
    ).toEqual(['winner', 'second', 'third', 'later', 'first']);
  });

  it('is stored as an ordinal plural, which a translation selects from', () => {
    const placeHash = hashOf('Places.svelte', 1);
    const translation = (t: 'o' | 'p') => ({
      t: 'Ordinal',
      i: 1,
      d: { t, b: { one: 'premier', other: 'suivant' } },
    });
    // French counts 0 as "one" in cardinals and as "other" in ordinals.
    expect(places(0, 'fr', { [placeHash]: translation('o') })).toContain(
      '<p class="place">suivant</p>'
    );
    expect(places(1, 'fr', { [placeHash]: translation('o') })).toContain(
      '<p class="place">premier</p>'
    );
    expect(analyze('Places.svelte').source).toMatchObject({
      t: 'Ordinal',
      d: { t: 'o' },
    });
  });
});

describe('a <Plural> outside <T>', () => {
  it('selects its form in the active locale alone', () => {
    delete (globalThis as { __generaltranslation?: unknown })
      .__generaltranslation;
    initializeGT({
      defaultLocale: 'fr',
      locales: ['fr', 'co'],
      loadTranslations: async () => ({}),
    });
    // Intl has no plural rules for Corsican, so it selects in the host's
    // locale. Zero is "one" in French, the default locale, which is not
    // tried.
    const form = new Intl.PluralRules('co').select(0);
    expect(
      html({
        component: BarePlural,
        props: { n: 0 },
        locale: 'co',
        // Without translations the provider renders the default locale.
        translations: {},
      })
    ).toBe(form === 'one' ? 'one item' : 'many items');
  });
});
