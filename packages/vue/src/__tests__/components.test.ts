import {
  Select as ReactBranch,
  Plural as ReactPlural,
  Var as ReactVar,
  prepareT as prepareReactT,
  renderTranslatedChildren as renderReactTranslatedChildren,
} from '@generaltranslation/react-core/components-rsc';
import { initializeI18nConfig as initializeReactI18nConfig } from '@generaltranslation/react-core/pure';
import type { JsxChildren } from '@generaltranslation/format';
import * as React from 'react';
import {
  compile,
  createSSRApp,
  defineComponent,
  h,
  nextTick,
  ref,
  type Component,
  type VNode,
  type VNodeChild,
} from 'vue';
import { renderToString } from 'vue/server-renderer';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { isBranchAttribute } from '../components/utils';
import {
  Select,
  Currency,
  DateTime,
  N,
  Num,
  Ordinal,
  Plural,
  RelativeTime,
  T,
  Var,
} from '../index';
import { serializeVueChildren } from '../rendering/translateVueChildren';
import {
  createTestGT,
  jsxHash,
  mount,
  renderWithPlugin,
  stripFragmentMarkers,
  textContent,
} from './testUtils';

type BranchTransformation = 'branch' | 'plural';
type BranchSourceValue =
  | 'rich'
  | 'rich siblings'
  | boolean
  | null
  | number
  | string;
type BranchTargetValue = JsxChildren;

const BRANCH_SOURCE_CASES = [
  { label: 'rich node', value: 'rich' },
  { label: 'two rich siblings', value: 'rich siblings' },
  { label: 'true', value: true },
  { label: 'positive number', value: 1 },
  { label: 'nonempty string', value: 'SOURCE TEXT' },
  { label: 'false', value: false },
  { label: 'null', value: null },
  { label: 'zero', value: 0 },
  { label: 'negative zero', value: -0 },
  { label: 'empty string', value: '' },
  { label: 'NaN', value: Number.NaN },
] as const satisfies ReadonlyArray<{
  label: string;
  value: BranchSourceValue;
}>;

const BRANCH_TARGET_CASES = [
  { label: 'true', value: true },
  { label: 'false', value: false },
  { label: 'null', value: null },
  { label: 'string', value: 'TARGET STRING' },
  { label: 'string array', value: ['TARGET A', 'TARGET B'] },
  {
    label: 'single element',
    value: { t: 'span', i: 2, c: 'TARGET ELEMENT' },
  },
  {
    label: 'single variable',
    value: { i: 3, v: 'v' },
  },
] as const satisfies ReadonlyArray<{
  label: string;
  value: BranchTargetValue;
}>;

const BRANCH_RENDER_MATRIX = BRANCH_SOURCE_CASES.flatMap((source) =>
  BRANCH_TARGET_CASES.map((target) => ({ source, target }))
);

describe('Select and Plural attributes', () => {
  beforeAll(() => {
    initializeReactI18nConfig({ defaultLocale: 'en' });
  });

  it('accepts primitive branch attributes', () => {
    const attributes: [string, unknown][] = [
      ['formal', 'Welcome'],
      ['count', 12],
      ['large', 12n],
      ['flag', false],
      ['enabled', true],
      ['empty', null],
      ['one', 'Singular'],
    ];

    expect(
      attributes.filter(([name, value]) => !isBranchAttribute(name, value))
    ).toEqual([]);
  });

  it('preserves direct boolean and null Select attributes in the rich wire source', () => {
    const source = serializeVueChildren([
      h(Select, {
        active: true,
        value: 'active',
        inactive: false,
        pending: '',
        unknown: null,
      }),
    ]);

    expect(source).toEqual({
      t: 'Select',
      i: 1,
      d: {
        b: {
          active: true,
          inactive: false,
          pending: '',
          unknown: null,
        },
        t: 's',
      },
    });
  });

  it('stores an Ordinal as an ordinal plural and selects with ordinal rules', async () => {
    const places = (component: Component, n: number) =>
      h(
        component,
        { n, _1: 'Winner', one: `${n}st`, two: `${n}nd`, few: `${n}rd` },
        { default: () => `${n}th` }
      );
    const b = {
      '=1': 'Winner',
      one: '2st',
      two: '2nd',
      few: '2rd',
      other: '2th',
    };
    expect(
      serializeVueChildren([places(Ordinal, 2), places(Plural, 2)])
    ).toEqual([
      { t: 'Ordinal', i: 1, d: { b, t: 'o' } },
      { t: 'Plural', i: 2, d: { b, t: 'p' } },
    ]);

    const numbers = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111];
    const template = (wrap: (plural: string) => string) =>
      numbers
        .map((n) =>
          wrap(
            `<Ordinal :n="${n}" one="${n}st" two="${n}nd" few="${n}rd">${n}th</Ordinal>`
          )
        )
        .join(' ');
    const expected =
      '1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 101st 111th';
    expect(await renderTemplate(template((plural) => plural))).toBe(expected);
    expect(await renderTemplate(template((plural) => `<T>${plural}</T>`))).toBe(
      expected
    );
    expect(
      await renderTemplate(
        '<Ordinal :n="1" _1="Winner" one="1st">nth</Ordinal> <Plural :n="2" one="1st" two="2nd">nth</Plural>'
      )
    ).toBe('Winner nth');
  });

  it('preserves primitive accepted Plural forms and rejects other attributes in the rich wire source', () => {
    const source = serializeVueChildren([
      h(Plural, {
        few: '',
        ignored: true,
        many: 0,
        n: 1,
        one: true,
        other: 'false',
        two: null,
        zero: false,
      }),
    ]);

    expect(source).toEqual({
      t: 'Plural',
      i: 1,
      d: {
        b: {
          few: '',
          many: '0',
          one: true,
          two: null,
          zero: false,
        },
        t: 'p',
      },
    });
  });

  it('serializes Select and Plural named slots before same-name primitive attributes', () => {
    const source = serializeVueChildren([
      h(
        Select,
        { value: 'formal', formal: false },
        {
          default: () => 'Fallback',
          formal: () => 'Named slot',
        }
      ),
      h(
        Plural,
        { n: 1, one: null },
        {
          default: () => 'Plural fallback',
          one: () => 'Named plural slot',
        }
      ),
    ]);

    expect(source).toEqual([
      {
        t: 'Select',
        i: 1,
        d: { b: { formal: 'Named slot', other: 'Fallback' }, t: 's' },
      },
      {
        t: 'Plural',
        i: 2,
        d: {
          b: { one: 'Named plural slot', other: 'Plural fallback' },
          t: 'p',
        },
      },
    ]);
  });

  it('preserves empty and literal named slots independently from default slots', () => {
    const source = serializeVueChildren([
      h(
        Select,
        { value: 'empty' },
        {
          empty: () => [],
          false: () => [false],
          null: () => [null],
          true: () => [true],
          undefined: () => [undefined],
        }
      ),
      h(
        Plural,
        { n: 1 },
        {
          few: () => [false],
          many: () => [null],
          one: () => [],
          two: () => [true],
        }
      ),
    ]);

    expect(source).toEqual([
      {
        t: 'Select',
        i: 1,
        d: {
          b: { empty: [], false: false, null: null, true: true },
          t: 's',
        },
      },
      {
        t: 'Plural',
        i: 2,
        d: {
          b: { few: false, many: null, one: [], two: true },
          t: 'p',
        },
      },
    ]);
  });

  it('does not invoke unsupported Plural named slots while serializing rich source', () => {
    let acceptedCalls = 0;
    let ignoredCalls = 0;
    const source = serializeVueChildren([
      h(
        Plural,
        { n: 1 },
        {
          ignored: () => {
            ignoredCalls += 1;
            return 'Ignored';
          },
          one: () => {
            acceptedCalls += 1;
            return 'One';
          },
        }
      ),
    ]);

    expect(source).toEqual({
      t: 'Plural',
      i: 1,
      d: { b: { one: 'One' }, t: 'p' },
    });
    expect(acceptedCalls).toBe(1);
    expect(ignoredCalls).toBe(0);
  });

  it('rejects reserved, non-content, and non-primitive attributes', () => {
    const attributes: [string, unknown][] = [
      ['value', 'formal'],
      ['class', 'secret'],
      ['style', 'color: red'],
      ['style', { color: 'red' }],
      ['n', 2],
      ['key', 'stable'],
      ['ref', 'component'],
      ['ref-for', true],
      ['ref-key', 'component'],
      ['ref_for', true],
      ['ref_key', 'component'],
      ['onClick', 'not a branch'],
      ['on-click', 'not a branch'],
      ['onVnodeMounted', 'not a branch'],
      ['data-note', 'private'],
      ['aria-label', 'Greeting'],
      ['formal', { label: 'Welcome' }],
      ['formal', ['Welcome']],
      ['formal', () => 'Welcome'],
      ['formal', undefined],
      ['formal', Symbol('Welcome')],
    ];

    expect(
      attributes.filter(([name, value]) => isBranchAttribute(name, value))
    ).toEqual([]);
    // Plural has no locales prop, so the name is a branch as in React.
    expect(isBranchAttribute('locales', 'fr')).toBe(true);
  });

  it.each([
    [
      'class',
      '<Select value="class" class="secret">Class fallback</Select>',
      'Class fallback',
    ],
    [
      'style',
      '<Select value="style" :style="{ color: \'red\' }">Style fallback</Select>',
      'Style fallback',
    ],
    [
      'listener',
      '<Select value="onClick" @click="handler">Listener fallback</Select>',
      'Listener fallback',
    ],
    [
      'object',
      '<Select value="formal" :formal="payload">Object fallback</Select>',
      'Object fallback',
    ],
    [
      'function',
      '<Select value="callback" :callback="handler">Function fallback</Select>',
      'Function fallback',
    ],
    [
      'data attribute',
      '<Select value="data-note" data-note="secret">Data fallback</Select>',
      'Data fallback',
    ],
    [
      'ARIA attribute',
      '<Select value="aria-label" aria-label="secret">ARIA fallback</Select>',
      'ARIA fallback',
    ],
  ])(
    'does not render a standalone %s value as branch content',
    async (_label, template, fallback) => {
      const html = await renderTemplate(template, () => ({
        handler: () => 'secret listener',
        payload: { label: 'secret object' },
      }));

      expect(html).toContain(fallback);
      expect(html).not.toContain('secret listener');
      expect(html).not.toContain('[object Object]');
    }
  );

  it.each([
    ['string', 'formal', 'formal="Welcome"', 'Welcome'],
    ['number', 'count', ':count="12"', '12'],
    ['bigint', 'large', ':large="12n"', '12'],
  ])(
    'renders a standalone %s branch attribute as text',
    async (_label, branch, attribute, expected) => {
      const html = await renderTemplate(
        `<Select value="${branch}" ${attribute}>Fallback</Select>`
      );

      expect(html).toContain(expected);
      expect(html).not.toContain('Fallback');
    }
  );

  it.each([
    ['false', ':flag="false"'],
    ['true', ':flag="true"'],
    ['null', ':flag="null"'],
  ])(
    'treats a standalone %s attribute as a present empty branch',
    async (label, attribute) => {
      const html = await renderTemplate(
        `<div>before<Select value="flag" ${attribute}>Fallback</Select>after</div>`
      );

      expect(html).toContain('beforeafter');
      expect(html).not.toContain('Fallback');
      expect(html).not.toContain(`>${label}<`);
    }
  );

  it('prefers a named Select slot over an attribute with the same name', async () => {
    const html = await renderTemplate(
      '<Select value="formal" formal="Attribute"><template #formal>Slot</template>Fallback</Select>'
    );

    expect(html).toContain('Slot');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('Fallback');
  });

  it('keeps empty Select slots and null Plural slots selected', async () => {
    const Root = defineComponent({
      setup() {
        return () =>
          h(T, null, {
            default: () => [
              'before',
              h(
                Select,
                { value: 'empty' },
                { default: () => ['Select fallback'], empty: () => [] }
              ),
              'after|',
              h(
                Plural,
                { n: 1 },
                { default: () => ['Plural fallback'], one: () => [null] }
              ),
            ],
          });
      },
    });

    expect(
      stripFragmentMarkers(
        await renderWithPlugin(Root, createTestGT({ defaultLocale: 'en' }))
      )
    ).toBe('beforeafter|');
  });

  it('selects a data-* named slot without treating the matching attribute as content', async () => {
    const html = await renderTemplate(
      '<Select value="data-note" data-note="Attribute"><template #data-note>Named slot</template>Fallback</Select>'
    );

    expect(html).toContain('Named slot');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('Fallback');
  });

  it('selects a data-* named slot inside default-locale rich content', async () => {
    const html = await renderTemplate(
      '<T><Select value="data-note" data-note="Attribute"><template #data-note>Source named slot</template>Source fallback</Select></T>'
    );

    expect(html).toContain('Source named slot');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('Source fallback');
  });

  it('selects a translated data-* named slot inside rich content', async () => {
    const source: JsxChildren = {
      t: 'Select',
      i: 1,
      d: {
        b: { 'data-note': 'Source named slot', other: 'Source fallback' },
        t: 's',
      },
    };
    const target: JsxChildren = {
      t: 'Select',
      i: 1,
      d: {
        b: {
          'data-note': 'Translated named slot',
          other: 'Translated fallback',
        },
        t: 's',
      },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('fr');

    const html = await renderTemplate(
      '<T><Select value="data-note" data-note="Attribute"><template #data-note>Source named slot</template>Source fallback</Select></T>',
      undefined,
      plugin
    );

    expect(html).toContain('Translated named slot');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('Source named slot');
    expect(html).not.toContain('Translated fallback');
  });

  it('uses the same filtered inputs for a rich Select hash', async () => {
    const source: JsxChildren = {
      t: 'Select',
      i: 1,
      d: {
        b: {
          formal: 'Slot source',
          count: '12',
          large: '12',
          flag: false,
          empty: null,
          other: 'Fallback',
        },
        t: 's',
      },
    };
    const target: JsxChildren = {
      t: 'Select',
      i: 1,
      d: {
        b: {
          formal: 'Slot traduit',
          count: 'douze',
          large: 'grand',
          flag: false,
          empty: null,
          other: 'Repli',
        },
        t: 's',
      },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('fr');

    const html = await renderTemplate(
      '<T><Select value="formal" class="secret" :style="{ color: \'red\' }" @click="handler" formal="Attribute" :count="12" :large="12n" :flag="false" :empty="null" :payload="payload" :callback="handler" data-note="private" aria-label="Greeting"><template #formal>Slot source</template>Fallback</Select></T>',
      () => ({
        handler: () => 'secret listener',
        payload: { label: 'secret object' },
      }),
      plugin
    );

    expect(html).toContain('Slot traduit');
    expect(html).not.toContain('Slot source');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('secret');
    expect(html).not.toContain('[object Object]');
  });

  it('filters standalone Plural attributes and keeps primitive forms', async () => {
    const html = await renderTemplate(
      '<div><Plural :n="1" :one="payload">Object fallback</Plural>|<Plural :n="1" one="One">Fallback</Plural>|<Plural :n="1" :one="1">Fallback</Plural></div>',
      () => ({ payload: { label: 'secret object' } })
    );

    expect(html).toContain('Object fallback|One|1');
    expect(html).not.toContain('[object Object]');
  });

  it('treats a standalone Plural false form as present and empty', async () => {
    const html = await renderTemplate(
      '<div>before<Plural :n="1" :one="false">Fallback</Plural>after</div>'
    );

    expect(html).toContain('beforeafter');
    expect(html).not.toContain('Fallback');
    expect(html).not.toContain('>false<');
  });

  it('treats a standalone Plural null form as present and empty', async () => {
    const html = await renderTemplate(
      '<div>before<Plural :n="1" :one="null">Fallback</Plural>after</div>'
    );

    expect(html).toContain('beforeafter');
    expect(html).not.toContain('>null<');
  });

  it.each([
    [0, 'None'],
    [1, 'Exactly one'],
    [5, 'Fallback'],
    ['guest', 'Someone'],
  ])(
    'renders standalone exact and fallback branches for %s',
    async (value, expected) => {
      const html = await renderTemplate(
        typeof value === 'number'
          ? `<Plural :n="${value}" _0="None" one="One"><template #_1>Exactly one</template>Fallback</Plural>`
          : `<Select value="${value}" admin="Admin">Someone</Select>`
      );

      expect(html).toContain(expected);
    }
  );

  it('prefers a named Plural slot over an attribute with the same name', async () => {
    const html = await renderTemplate(
      '<Plural :n="1" one="Attribute"><template #one>Slot</template>Fallback</Plural>'
    );

    expect(html).toContain('Slot');
    expect(html).not.toContain('Attribute');
    expect(html).not.toContain('Fallback');
  });

  it('uses the default plural rules when the default locale is active', async () => {
    const html = await renderTemplate(
      '<Plural :n="0"><template #one>French one</template><template #default>English other</template></Plural>',
      () => ({}),
      createTestGT({ defaultLocale: 'en' })
    );

    expect(html).toContain('English other');
    expect(html).not.toContain('French one');
  });

  it('uses the active locale plural rules before the default locale', async () => {
    const plugin = createTestGT({ defaultLocale: 'en' });
    await plugin.setLocale('fr');
    const html = await renderTemplate(
      '<Plural :n="0"><template #one>French one</template><template #default>English other</template></Plural>',
      () => ({}),
      plugin
    );

    expect(html).toContain('French one');
    expect(html).not.toContain('English other');
  });

  it('pairs the branch a translation picks with the source other branch', async () => {
    const source: JsxChildren = {
      t: 'Plural',
      i: 1,
      d: { b: { '=0': 'None', other: { t: 'b', i: 2, c: 'items' } }, t: 'p' },
    };
    // Russian has no =0 branch and counts 0 as "many", which English lacks.
    const target: JsxChildren = {
      t: 'Plural',
      i: 1,
      d: {
        b: {
          one: { t: 'b', i: 2, c: 'элемент' },
          few: { t: 'b', i: 2, c: 'элемента' },
          many: { t: 'b', i: 2, c: 'элементов' },
          other: { t: 'b', i: 2, c: 'элемента' },
        },
        t: 'p',
      },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('ru');

    expect(
      await renderTemplate(
        '<T><Plural :n="0" _0="None"><template #default><b>items</b></template></Plural></T>',
        undefined,
        plugin
      )
    ).toBe('<b>элементов</b>');
  });

  describe('a count in a translated branch', () => {
    // Russian picks "one" for 21 too, so its branch shows the count, which
    // the English "one" branch leaves out.
    const count = { i: 2, v: '#' } as const;
    const render = async (
      branches: Record<string, JsxChildren>,
      one: JsxChildren,
      props: Record<string, unknown>,
      slots: Record<string, () => VNodeChild>
    ) => {
      const source: JsxChildren = {
        t: 'Plural',
        i: 1,
        d: { b: branches, t: 'p' },
      };
      const target: JsxChildren = {
        t: 'Plural',
        i: 1,
        d: { b: { one }, t: 'p' },
      };
      const plugin = createTestGT({
        defaultLocale: 'en',
        loadTranslations: async () => ({ [jsxHash(source)]: target }),
      });
      await plugin.setLocale('ru');
      const Root = defineComponent({
        setup: () => () =>
          h(T, null, () => h(Plural, { n: 21, ...props }, slots)),
      });
      return stripFragmentMarkers(
        await renderToString(createSSRApp(Root).use(plugin))
      );
    };

    it.each(['One file', ''])(
      'renders the count even when the source branch is %j',
      async (one) => {
        const branches = { one, other: 'Files' };
        const slots = { default: () => 'Files' };

        expect(await render(branches, [count, ' файл'], { one }, slots)).toBe(
          '21 файл'
        );
        expect(await render(branches, count, { one }, slots)).toBe('21');
      }
    );

    it('is not the variable of the same id in the source branch', async () => {
      expect(
        await render(
          { one: [{ i: 2, v: 'n' }, ' MB file'], other: 'Files' },
          [count, ' файл, ', { i: 2, v: 'n' }, ' МБ'],
          {},
          {
            one: () => [h(Num, { value: 100 }), ' MB file'],
            default: () => 'Files',
          }
        )
      ).toBe('21 файл, 100 МБ');
    });

    it('reaches into elements and a <Select>, and stops at a nested <Plural>', async () => {
      const other = { default: () => 'Files' };
      expect(
        await render(
          { one: { t: 'b', i: 2, c: 'One file' }, other: 'Files' },
          { t: 'b', i: 2, c: [count, ' файл'] },
          {},
          { one: () => h('b', 'One file'), ...other }
        )
      ).toBe('<b>21 файл</b>');

      expect(
        await render(
          {
            one: { t: 'Select', i: 2, d: { b: { a: 'file' }, t: 's' } },
            other: 'Files',
          },
          { t: 'Select', i: 2, d: { b: { a: [count, ' файл'] }, t: 's' } },
          {},
          { one: () => h(Select, { value: 'a', a: 'file' }), ...other }
        )
      ).toBe('21 файл');

      expect(
        await render(
          {
            one: { t: 'Plural', i: 2, d: { b: { other: 'files' }, t: 'p' } },
            other: 'Files',
          },
          { t: 'Plural', i: 2, d: { b: { many: [count, ' файлов'] }, t: 'p' } },
          {},
          { one: () => h(Plural, { n: 5 }, () => 'files'), ...other }
        )
      ).toBe('5 файлов');
    });
  });

  it('lets the source pick when the translation has no branch for the value', async () => {
    const source: JsxChildren = {
      t: 'Select',
      i: 1,
      d: { b: { a: 'A', b: 'B', other: 'Other' }, t: 's' },
    };
    const target: JsxChildren = {
      t: 'Select',
      i: 1,
      d: { b: { b: 'B traduit' }, t: 's' },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('fr');

    expect(
      await renderTemplate(
        '<T><Select value="a" a="A" b="B">Other</Select></T>',
        undefined,
        plugin
      )
    ).toBe('A');
  });

  it('picks an ordinal branch among the branches of the translation', async () => {
    const source: JsxChildren = {
      t: 'Ordinal',
      i: 1,
      d: { b: { one: '1st', two: '2nd', other: 'nth' }, t: 'o' },
    };
    // Swedish counts 2 as "one" in ordinals and as "other" in cardinals.
    const target: JsxChildren = {
      t: 'Ordinal',
      i: 1,
      d: { b: { one: ':a', other: ':e' }, t: 'o' },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('sv');

    expect(
      await renderTemplate(
        '<T><Ordinal :n="2" one="1st" two="2nd">nth</Ordinal></T>',
        undefined,
        plugin
      )
    ).toBe(':a');
  });

  it('uses the same filtered inputs for a rich Plural hash', async () => {
    const source: JsxChildren = {
      t: 'Plural',
      i: 1,
      d: { b: { other: 'Other' }, t: 'p' },
    };
    const target: JsxChildren = {
      t: 'Plural',
      i: 1,
      d: { b: { other: 'Autres' }, t: 'p' },
    };
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await plugin.setLocale('fr');

    const html = await renderTemplate(
      '<T><Plural :n="2" class="secret" :style="{ color: \'red\' }" @click="handler" :one="payload" data-note="private" aria-label="Items">Other</Plural></T>',
      () => ({
        handler: () => 'secret listener',
        payload: { label: 'secret object' },
      }),
      plugin
    );

    expect(html).toContain('Autres');
    expect(html).not.toContain('Other');
    expect(html).not.toContain('secret');
    expect(html).not.toContain('[object Object]');
  });

  it('uses a React-canonical boolean/null branch hash and renders both source and target values as empty', async () => {
    // React's persisted wire format keeps boolean and null branch values as
    // primitives even though they render no visible content.
    const source: JsxChildren = [
      'before',
      {
        t: 'Select',
        i: 1,
        d: { b: { active: true }, t: 's' },
      },
      {
        t: 'Select',
        i: 2,
        d: { b: { inactive: false }, t: 's' },
      },
      {
        t: 'Select',
        i: 3,
        d: { b: { unknown: null }, t: 's' },
      },
      'after',
    ];
    const target: JsxChildren = [
      'avant',
      {
        t: 'Select',
        i: 1,
        d: { b: { active: false }, t: 's' },
      },
      {
        t: 'Select',
        i: 2,
        d: { b: { inactive: true }, t: 's' },
      },
      {
        t: 'Select',
        i: 3,
        d: { b: { unknown: null }, t: 's' },
      },
      'après',
    ];
    const Root = defineComponent({
      setup() {
        return () =>
          h(T, null, {
            default: () => [
              'before',
              h(Select, { active: true, value: 'active' }),
              h(Select, { value: 'inactive', inactive: false }),
              h(Select, { value: 'unknown', unknown: null }),
              'after',
            ],
          });
      },
    });

    const defaultHtml = stripFragmentMarkers(
      await renderWithPlugin(Root, createTestGT({ defaultLocale: 'en' }))
    );
    expect(defaultHtml).toContain('beforeafter');
    expect(defaultHtml).not.toContain('true');
    expect(defaultHtml).not.toContain('null');

    const translatedPlugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({ [jsxHash(source)]: target }),
    });
    await translatedPlugin.setLocale('fr');
    const translatedHtml = stripFragmentMarkers(
      await renderWithPlugin(Root, translatedPlugin)
    );

    expect(translatedHtml).toContain('avantaprès');
    expect(translatedHtml).not.toContain('before');
    expect(translatedHtml).not.toContain('false');
    expect(translatedHtml).not.toContain('null');
  });

  // One test per transformation walks the whole source/target matrix and
  // reports every combination whose Vue output differs from React's.
  it.each(['branch', 'plural'] as const)(
    'matches React for every %s source and target combination',
    async (transformation) => {
      const mismatches: Record<string, unknown>[] = [];
      for (const { source, target } of BRANCH_RENDER_MATRIX) {
        const labels = { source: source.label, target: target.label };
        try {
          const react = renderReactMatrixCase(
            transformation,
            source.value,
            target.value
          );
          const vue = await renderVueMatrixCase(
            transformation,
            source.value,
            target.value
          );
          if (vue !== react) mismatches.push({ ...labels, react, vue });
        } catch (error) {
          mismatches.push({ ...labels, error: String(error) });
        }
      }

      expect(mismatches).toEqual([]);
    }
  );
});

describe('<N>, the count of its <Plural>', () => {
  // The same source as gt-react and the extractors write.
  const source: JsxChildren = {
    t: 'Plural',
    i: 1,
    d: {
      b: {
        one: 'One file',
        other: [{ t: 'b', i: 2, c: { i: 3, v: '#' } }, ' files'],
      },
      t: 'p',
    },
  };
  const files = (n: number) =>
    h(Plural, { n, one: 'One file' }, () => [h('b', null, h(N)), ' files']);
  const render = async (
    root: () => VNodeChild,
    locale = 'en',
    translations: Record<string, JsxChildren> = {}
  ) => {
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => translations,
    });
    await plugin.setLocale(locale);
    return stripFragmentMarkers(
      await renderToString(
        createSSRApp(defineComponent({ setup: () => root })).use(plugin)
      )
    );
  };

  it('renders the count in a <Plural> outside <T>', async () => {
    expect(await render(() => files(1234))).toBe('<b>1,234</b> files');
    expect(await render(() => files(1))).toBe('One file');
  });

  it('renders the count in the source of a <T>', async () => {
    expect(await render(() => h(T, null, () => files(1234)))).toBe(
      '<b>1,234</b> files'
    );
  });

  it('renders the count where a translation puts it', async () => {
    // Russian picks "one" for 21 too, so it shows the count there.
    const count = { i: 3, v: '#' } as const;
    const translations = {
      [jsxHash(source)]: {
        t: 'Plural',
        i: 1,
        d: {
          b: {
            one: [count, ' файл'],
            other: [{ t: 'b', i: 2, c: count }, ' файла'],
          },
          t: 'p',
        },
      } satisfies JsxChildren,
    };
    const translated = (n: number) =>
      render(() => h(T, null, () => files(n)), 'ru', translations);

    expect(await translated(21)).toBe('21 файл');
    expect(await translated(22)).toBe('<b>22</b> файла');
  });

  it('renders the count in the translation of a <T> inside its <Plural>', async () => {
    const inner: JsxChildren = [{ i: 1, v: '#' }, ' files'];
    expect(
      await render(
        () => h(Plural, { n: 5 }, () => h(T, null, () => [h(N), ' files'])),
        'ru',
        { [jsxHash(inner)]: [{ i: 1, v: '#' }, ' файлов'] }
      )
    ).toBe('5 файлов');
  });

  it('uses the nearest count across nested cardinal and ordinal branches', async () => {
    const nested = () =>
      h(Plural, { n: 7 }, () => [
        h(N),
        '/',
        h(
          Ordinal,
          { n: 2 },
          { two: () => [h(N), 'nd'], default: () => [h(N), 'th'] }
        ),
        '/',
        h(N),
      ]);
    expect(await render(nested)).toBe('7/2nd/7');
    expect(await render(() => h(T, null, nested))).toBe('7/2nd/7');
    const count = { v: '#', i: 2 } as const;
    expect(
      await render(() => h(T, null, nested), 'fr', {
        [jsxHash(serializeVueChildren(nested()))]: {
          t: 'Plural',
          i: 1,
          d: {
            t: 'p',
            b: {
              other: [
                count,
                '/',
                {
                  t: 'Ordinal',
                  i: 3,
                  d: { t: 'o', b: { other: [count, 'e'] } },
                },
                '/',
                count,
              ],
            },
          },
        },
      })
    ).toBe('7/2e/7');
  });

  it('reports an orphan and renders nothing in production', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await render(() => ['Total: ', h(N)])).toBe('Total: ');
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('<N> has no count to show')
      );
    } finally {
      error.mockRestore();
    }
  });

  it('throws for an orphan in development, inside and outside <T>', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    try {
      await expect(render(() => h(N))).rejects.toThrow(
        '<N> has no count to show'
      );
      await expect(render(() => h(T, null, () => h(N)))).rejects.toThrow(
        '<N> has no count to show'
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  // <T> renders a plural's branch without mounting the <Plural>.
  describe('rendered by another component', () => {
    const Count = defineComponent({ setup: () => () => h(N) });
    const counted = () =>
      h(T, null, () => h(Plural, { n: 1234 }, () => [h(Count), ' files']));

    it.each(['en', 'de'])(
      'uses the source locale for an untranslated <T> in %s',
      async (locale) => {
        expect(await render(counted, locale)).toBe('1,234 files');
      }
    );

    it('renders the count in a translation', async () => {
      const source: JsxChildren = {
        t: 'Plural',
        i: 1,
        d: { b: { other: [{ t: 'C2', i: 2 }, ' files'] }, t: 'p' },
      };
      expect(
        await render(counted, 'fr', {
          [jsxHash(source)]: {
            t: 'Plural',
            i: 1,
            d: { b: { other: [{ t: 'C2', i: 2 }, ' fichiers'] }, t: 'p' },
          },
        })
      ).toBe('1\u202f234 fichiers');
    });

    it.each(['en', 'fr'])(
      'stays mounted when the count changes in %s',
      async (locale) => {
        let setupCount = 0;
        const Stateful = defineComponent({
          setup() {
            setupCount += 1;
            return () => h(N);
          },
        });
        const source: JsxChildren = {
          t: 'Plural',
          i: 1,
          d: { b: { other: [{ t: 'C2', i: 2 }, ' files'] }, t: 'p' },
        };
        const plugin = createTestGT({
          defaultLocale: 'en',
          loadTranslations: async () => ({ [jsxHash(source)]: source }),
        });
        await plugin.setLocale(locale);
        const n = ref(1234);
        const mounted = mount(
          defineComponent({
            setup: () => () =>
              h(T, null, () =>
                h(Plural, { n: n.value }, () => [h(Stateful), ' files'])
              ),
          }),
          plugin
        );

        n.value = 2345;
        await nextTick();

        expect(textContent(mounted.root)).toBe(
          `${new Intl.NumberFormat(locale).format(2345)} files`
        );
        expect(setupCount).toBe(1);
        mounted.app.unmount();
      }
    );
  });
});

describe('gt-vue formatting components', () => {
  it('keeps only explicit, nonempty variable labels in the rich source', () => {
    expect(
      serializeVueChildren([
        h(Var, { name: 'user' }, () => 'Ada'),
        h(Num, { name: 'quantity', value: 3 }),
        h(Currency, { name: 'price', currency: 'USD', value: 10 }),
        h(DateTime, { name: 'date', value: new Date(0) }),
        h(RelativeTime, { name: 'age', value: -3, unit: 'day' }),
        h(Var, { name: '' }, () => 'Grace'),
      ])
    ).toEqual([
      { i: 1, k: 'user', v: 'v' },
      { i: 2, k: 'quantity', v: 'n' },
      { i: 3, k: 'price', v: 'c' },
      { i: 4, k: 'date', v: 'd' },
      { i: 5, k: 'age', v: 'rt' },
      { i: 6, v: 'v' },
    ]);
  });

  it('formats dates in the configured time zone unless the component overrides it', async () => {
    const value = new Date('2024-01-01T23:00:00Z');
    const Root = () => [
      h(DateTime, { value }),
      '|',
      h(T, null, () => h(DateTime, { value, options: { timeZone: 'UTC' } })),
    ];
    const plugin = createTestGT({
      defaultLocale: 'en',
      timeZone: 'Asia/Tokyo',
    });
    expect(stripFragmentMarkers(await renderWithPlugin(Root, plugin))).toBe(
      'Jan 2, 2024|Jan 1, 2024'
    );
  });

  it('formats relative dates and offsets in the content locale, reordered by id', async () => {
    const children = () => [
      h(RelativeTime, {
        baseDate: new Date(0),
        name: 'when',
        value: new Date(3600000),
      }),
      '|',
      h(RelativeTime, {
        name: 'when',
        options: { numeric: 'auto' },
        unit: 'day',
        value: -1,
      }),
    ];
    const Root = () => h(T, null, children);
    const source = serializeVueChildren(children());
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({
        [jsxHash(source)]: [{ i: 2, v: 'rt' }, '|', { i: 1, v: 'rt' }],
      }),
    });
    expect(stripFragmentMarkers(await renderWithPlugin(Root, plugin))).toBe(
      'in 1 hour|yesterday'
    );
    await plugin.setLocale('fr');
    expect(stripFragmentMarkers(await renderWithPlugin(Root, plugin))).toBe(
      'hier|dans 1 heure'
    );
  });

  it('formats number, bigint, currency, Date, and epoch values', async () => {
    const Root = defineComponent({
      setup() {
        return () =>
          h('div', [
            h(Num, { value: 1234.5 }),
            '|',
            h(Num, { value: 12345678901234567890n }),
            '|',
            h(Currency, { currency: 'USD', value: 12 }),
            '|',
            h(DateTime, {
              options: { timeZone: 'UTC', year: 'numeric' },
              value: new Date('2024-01-01T00:00:00.123Z'),
            }),
            '|',
            h(DateTime, {
              options: { timeZone: 'UTC', year: 'numeric' },
              value: 1704067200000,
            }),
            '|',
            h(DateTime, { options: { timeZone: 'UTC' }, value: 1704067200000 }),
          ]);
      },
    });
    const warnings: string[] = [];
    const app = createSSRApp(Root).use(createTestGT({ defaultLocale: 'en' }));
    app.config.warnHandler = (message) => warnings.push(message);

    expect(stripFragmentMarkers(await renderToString(app))).toContain(
      '1,234.5|12,345,678,901,234,567,890|$12.00|2024|2024|Jan 1, 2024'
    );
    expect(warnings).toEqual([]);
  });

  it('does not treat formatter slot children as values', async () => {
    const slot = vi.fn(() => '999');
    const Root = defineComponent({
      setup() {
        return () =>
          h('div', [
            h(Num, { value: 2 }, { default: slot }),
            h(Currency, { currency: 'USD', value: 3 }, { default: slot }),
            h(
              DateTime,
              {
                options: { timeZone: 'UTC', year: 'numeric' },
                value: 1704067200000,
              },
              { default: slot }
            ),
          ]);
      },
    });

    expect(
      stripFragmentMarkers(
        await renderWithPlugin(Root, createTestGT({ defaultLocale: 'en' }))
      )
    ).toContain('2$3.002024');
    expect(slot).not.toHaveBeenCalled();
  });

  it('returns invalid dates unchanged', async () => {
    const Root = defineComponent({
      setup() {
        return () => h(DateTime, { value: new Date('definitely-not-a-date') });
      },
    });

    expect(
      await renderWithPlugin(Root, createTestGT({ defaultLocale: 'en' }))
    ).toContain('Invalid Date');
  });

  it('renders null values as empty without prop warnings', async () => {
    const Root = defineComponent({
      setup() {
        return () =>
          h('div', [
            h(Num, { value: null }),
            h(Currency, { currency: 'USD', value: null }),
            h(DateTime, { value: null }),
            h(RelativeTime, { value: null }),
          ]);
      },
    });
    const warnings: string[] = [];
    const app = createSSRApp(Root).use(createTestGT({ defaultLocale: 'en' }));
    app.config.warnHandler = (message) => warnings.push(message);

    expect(stripFragmentMarkers(await renderToString(app))).toBe('<div></div>');
    expect(warnings).toEqual([]);
  });

  it('formats with Latin digits and the Gregorian calendar, as gt-react does', async () => {
    const date = new Date(Date.UTC(2020, 4, 6, 12));
    const Root = defineComponent({
      setup() {
        return () => [
          h(Num, { value: 1234.5 }),
          ' ',
          h(DateTime, {
            options: { dateStyle: 'short', timeZone: 'UTC' },
            value: date,
          }),
        ];
      },
    });
    // Persian has digits and a calendar of its own, so both defaults show.
    const app = createSSRApp(Root).use(
      createTestGT({ defaultLocale: 'en', locale: 'fa-IR' })
    );

    expect(stripFragmentMarkers(await renderToString(app))).toBe(
      `${new Intl.NumberFormat('fa-IR', { numberingSystem: 'latn' }).format(1234.5)} ${new Intl.DateTimeFormat('fa-IR', { calendar: 'gregory', dateStyle: 'short', numberingSystem: 'latn', timeZone: 'UTC' }).format(date)}`
    );
  });

  it.each([
    [{ currency: 'USD' }],
    [{ currency: undefined }],
    [{ style: 'percent' }],
  ] as const)(
    'keeps the currency prop of <Currency> over options %j',
    async (options) => {
      const Root = defineComponent({
        setup() {
          return () =>
            h(Currency, {
              currency: 'EUR',
              options,
              value: 12,
            });
        },
      });

      expect(
        stripFragmentMarkers(
          await renderWithPlugin(Root, createTestGT({ defaultLocale: 'en' }))
        )
      ).toBe('€12.00');
    }
  );

  it('ignores fallthrough attributes without warning for unwrapped values', async () => {
    let listenerCalls = 0;
    const fallthrough = {
      class: 'ignored-class',
      'data-ignored': 'ignored-data',
      onClick: () => {
        listenerCalls += 1;
      },
      title: 'ignored-title',
    };
    const Root = defineComponent({
      setup() {
        return () =>
          h('div', [
            h(Var, fallthrough, { default: () => 'Ada' }),
            h(Var, fallthrough, {
              default: () => h('span', { id: 'inner' }, 'Grace'),
            }),
            h(Num, { ...fallthrough, value: 2 }),
            h(Currency, {
              ...fallthrough,
              currency: 'USD',
              value: 3,
            }),
            h(DateTime, {
              ...fallthrough,
              options: { timeZone: 'UTC', year: 'numeric' },
              value: 1704067200000,
            }),
          ]);
      },
    });
    const warnings: string[] = [];
    const app = createSSRApp(Root).use(createTestGT({ defaultLocale: 'en' }));
    app.config.warnHandler = (message) => warnings.push(message);

    const html = await renderToString(app);

    expect(html).toContain('Ada');
    expect(html).toContain('<span id="inner">Grace</span>');
    expect(html).toContain('2');
    expect(html).toContain('$3.00');
    expect(html).toContain('2024');
    expect(html).not.toContain('ignored-');
    expect(listenerCalls).toBe(0);
    expect(warnings).toEqual([]);
  });
});

/** Renders a compiled Vue template through the server renderer. */
async function renderTemplate(
  template: string,
  setup: () => Record<string, unknown> = () => ({}),
  plugin = createTestGT({ defaultLocale: 'en' })
): Promise<string> {
  const Root = defineComponent({
    components: { Select, Ordinal, Plural, T } satisfies Record<
      string,
      Component
    >,
    render: compile(template),
    setup,
  });
  const app = createSSRApp(Root);
  app.use(plugin);
  return stripFragmentMarkers(await renderToString(app));
}

/** Renders one matrix case through React's canonical rich-content pipeline. */
function renderReactMatrixCase(
  transformation: BranchTransformation,
  sourceValue: BranchSourceValue,
  targetValue: BranchTargetValue
): string {
  const prepared = prepareReactT({
    locale: 'en',
    params: {},
    sourceChildren: createReactMatrixSource(transformation, sourceValue),
  });
  const target = createMatrixTarget(transformation, targetValue);
  const rendered = renderReactTranslatedChildren({
    locales: ['fr'],
    source: prepared.taggedSourceChildren,
    target,
  });
  return serializeReactResult(rendered);
}

/** Renders the equivalent matrix case through the gt-vue T component. */
async function renderVueMatrixCase(
  transformation: BranchTransformation,
  sourceValue: BranchSourceValue,
  targetValue: BranchTargetValue
): Promise<string> {
  const source = serializeVueChildren([
    createVueMatrixSource(transformation, sourceValue),
  ]);
  const target = createMatrixTarget(transformation, targetValue);
  const plugin = createTestGT({
    defaultLocale: 'en',
    loadTranslations: async () => ({ [jsxHash(source)]: target }),
  });
  await plugin.setLocale('fr');
  const Root = defineComponent({
    setup() {
      return () =>
        h(T, null, {
          default: () => createVueMatrixSource(transformation, sourceValue),
        });
    },
  });

  return stripFragmentMarkers(await renderWithPlugin(Root, plugin)).replaceAll(
    '<!---->',
    ''
  );
}

/** Creates a React Select or Plural with an explicit rich default. */
function createReactMatrixSource(
  transformation: BranchTransformation,
  sourceValue: BranchSourceValue
): React.ReactElement {
  const branchName = transformation === 'branch' ? 'selected' : 'other';
  const props: Record<string, unknown> = {
    children: React.createElement('em', null, 'SOURCE DEFAULT'),
    ...(transformation === 'branch'
      ? { value: branchName }
      : {
          _locale: 'en',
          n: 2,
        }),
    [branchName]:
      sourceValue === 'rich'
        ? React.createElement('strong', null, 'SOURCE BRANCH')
        : sourceValue === 'rich siblings'
          ? [
              React.createElement('strong', { key: 'element' }, 'SOURCE FIRST'),
              React.createElement(
                ReactVar,
                { key: 'variable' },
                'SOURCE VARIABLE'
              ),
            ]
          : sourceValue,
  };
  const component = transformation === 'branch' ? ReactBranch : ReactPlural;
  return React.createElement(
    component as React.ComponentType<Record<string, unknown>>,
    props
  );
}

/** Creates a Vue Select or Plural with the same explicit rich default. */
function createVueMatrixSource(
  transformation: BranchTransformation,
  sourceValue: BranchSourceValue
): VNode {
  const branchName = transformation === 'branch' ? 'selected' : 'other';
  const props: Record<string, unknown> =
    transformation === 'branch' ? { value: branchName } : { n: 2 };
  const slots: Record<string, () => VNodeChild> = {
    default: () => h('em', null, 'SOURCE DEFAULT'),
  };
  if (sourceValue === 'rich') {
    slots[branchName] = () => h('strong', null, 'SOURCE BRANCH');
  } else if (sourceValue === 'rich siblings') {
    slots[branchName] = () => [
      h('strong', null, 'SOURCE FIRST'),
      h(Var, { key: 'variable' }, { default: () => 'SOURCE VARIABLE' }),
    ];
  } else {
    props[branchName] = sourceValue;
  }
  return h(transformation === 'branch' ? Select : Plural, props, slots);
}

/** Builds a translated transform record with an explicit target default. */
function createMatrixTarget(
  transformation: BranchTransformation,
  value: BranchTargetValue
): JsxChildren {
  const branchName = transformation === 'branch' ? 'selected' : 'other';
  return {
    t: transformation === 'branch' ? 'Select' : 'Plural',
    i: 1,
    d: {
      b: { [branchName]: value },
      t: transformation === 'branch' ? 'b' : 'p',
    },
    c: 'TARGET DEFAULT',
  };
}

/** Serializes the small React result grammar used by the parity matrix. */
function serializeReactResult(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (
    typeof node === 'string' ||
    typeof node === 'number' ||
    typeof node === 'bigint'
  ) {
    return String(node);
  }
  if (Array.isArray(node)) return node.map(serializeReactResult).join('');
  if (!React.isValidElement(node)) return '';

  const children = (node.props as { children?: React.ReactNode }).children;
  const content = serializeReactResult(children);
  return typeof node.type === 'string'
    ? `<${node.type}>${content}</${node.type}>`
    : content;
}
