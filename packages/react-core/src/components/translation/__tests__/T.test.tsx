import { readFileSync } from 'node:fs';
import { isValidElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { derive } from 'gt-i18n';
import { hashContent, initializeI18nConfig } from 'gt-i18n/internal';
import { initializeI18nConfig as initializeReactI18nConfig } from '../../../setup/i18nConfig';
import { useTranslate } from '../../../hooks/external-store';
import { setReactI18nCache } from '../../../i18n-cache/singleton-operations';
import { Var } from '../../variables/Var';
import { GtInternalTranslateJsx, T } from '../T';
import { RscT } from '../T.rsc';
import { RscTx } from '../Tx.rsc';
import type { ReactI18nCache } from '../../../i18n-cache/ReactI18nCache';

const conditions = vi.hoisted(() => ({ locale: 'fr', enableI18n: true }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <V,>(factory: () => V): V => factory(),
}));

vi.mock('../../../hooks/condition-store', () => ({
  getLiveSwitch: () => undefined,
  useLocale: () => conditions.locale,
  useEnableI18n: () => conditions.enableI18n,
}));

vi.mock('../../../hooks/i18n-config', () => ({
  useDefaultLocale: () => 'en',
}));

vi.mock('../../../hooks/external-store', () => ({
  useTranslate: vi.fn(),
}));

vi.mock('../../../i18n-store/useI18nStore', () => ({
  useI18nStore: () => ({ getTranslateSnapshot: vi.fn() }),
  useTranslationsSnapshot: () => ({}),
}));

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

const getLookupTranslation = vi.fn();

const deriveContext = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../../test-fixtures/derive-context.json',
      import.meta.url
    ),
    'utf8'
  )
) as {
  source: string;
  variants: { context: 'formal' | 'casual'; hash: string }[];
};

function setup() {
  initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
  });
  setReactI18nCache({
    getLookupTranslation,
    lookupTranslationWithFallback: async (
      _locale: string,
      ...lookup: Parameters<typeof hashContent>
    ) => hashContent(...lookup),
  } as unknown as ReactI18nCache);
}

describe('RscT', () => {
  beforeEach(() => {
    resetGTGlobals();
    vi.clearAllMocks();
    setup();
  });

  it('loads translations and looks up with the explicit locale', async () => {
    const lookupTranslation = vi.fn(() => 'Bonjour');
    getLookupTranslation.mockResolvedValue(lookupTranslation);

    await expect(
      RscT({ children: 'Hello', _locale: 'fr', _enableI18n: true })
    ).resolves.toBe('Bonjour');

    expect(getLookupTranslation).toHaveBeenCalledWith('fr');
    expect(lookupTranslation).toHaveBeenCalledWith(
      'Hello',
      expect.objectContaining({
        $format: 'JSX',
        $locale: 'fr',
      })
    );
  });

  // The lookups return the catalog key in place of a translation.
  it.each(deriveContext.variants)(
    'looks up context={derive($context)} by the hash the CLI extracts',
    async ({ context, hash }) => {
      getLookupTranslation.mockResolvedValue(hashContent);
      const props = {
        children: deriveContext.source,
        context: derive(context),
        _locale: 'fr',
        _enableI18n: true,
      };

      await expect(RscT(props)).resolves.toBe(hash);
      await expect(RscTx(props)).resolves.toBe(hash);
    }
  );

  it('renders source without loading translations for the default locale', async () => {
    await expect(
      RscT({ children: 'Hello', _locale: 'en', _enableI18n: true })
    ).resolves.toBe('Hello');

    expect(getLookupTranslation).not.toHaveBeenCalled();
  });

  it('renders source without loading translations when i18n is disabled', async () => {
    await expect(
      RscT({ children: 'Hello', _locale: 'fr', _enableI18n: false })
    ).resolves.toBe('Hello');

    expect(getLookupTranslation).not.toHaveBeenCalled();
  });
});

/** The markup a node renders, calling function components as React would. */
function markup(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return `${node}`;
  if (Array.isArray(node)) return node.map(markup).join('');
  if (!isValidElement<{ children?: ReactNode }>(node)) return '';
  const { type, props } = node;
  if (typeof type === 'function') {
    return markup((type as (props: object) => ReactNode)(props));
  }
  if (typeof type === 'string') {
    return `<${type}>${markup(props.children)}</${type}>`;
  }
  return markup(props.children);
}

describe.each([
  ['T', T],
  ['GtInternalTranslateJsx', GtInternalTranslateJsx],
])('spliced %s', (_name, Component) => {
  const name = 'Ada';
  const source = (
    <p>
      Hello, <Var>{name}</Var>
    </p>
  );

  beforeEach(() => {
    resetGTGlobals();
    vi.clearAllMocks();
    setup();
    conditions.locale = 'fr';
    conditions.enableI18n = true;
  });

  it.each([
    ['the source for null', null, true, '<p>Hello, Ada</p>'],
    [
      'the spliced translation',
      { c: ['Bonjour, ', { i: 2, v: 'v' }], i: 1, t: 'p' },
      true,
      '<p>Bonjour, Ada</p>',
    ],
    [
      'the source when i18n is disabled',
      { c: ['Bonjour, ', { i: 2, v: 'v' }], i: 1, t: 'p' },
      false,
      '<p>Hello, Ada</p>',
    ],
  ])('renders %s without a lookup', (_case, _spliced, enableI18n, expected) => {
    conditions.enableI18n = enableI18n;

    expect(markup(Component({ children: source, _spliced }))).toBe(expected);
    expect(useTranslate).not.toHaveBeenCalled();
    expect(getLookupTranslation).not.toHaveBeenCalled();
  });

  it('preserves data-_gt-hash when id-tagging is enabled', () => {
    resetGTGlobals();
    initializeReactI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      _tagIds: true,
    });
    const wrapper = Component({
      children: source,
      _spliced: { c: ['Bonjour, ', { i: 2, v: 'v' }], i: 1, t: 'p' },
    });
    expect(isValidElement(wrapper)).toBe(true);
    const rendered = (
      wrapper as { type: (props: object) => ReactNode; props: object }
    ).type((wrapper as { props: object }).props);
    expect(isValidElement(rendered)).toBe(true);
    expect(
      (rendered as { props: Record<string, unknown> }).props['data-_gt-hash']
    ).toMatch(/^[0-9a-f]{16}$/);
  });

  it('gives spliced and lookup branches distinct component identities to keep hook order stable', () => {
    const splicedEl = Component({
      children: source,
      _spliced: { c: ['Bonjour, ', { i: 2, v: 'v' }], i: 1, t: 'p' },
    });
    const lookupEl = Component({ children: source });
    expect(isValidElement(splicedEl)).toBe(true);
    expect(isValidElement(lookupEl)).toBe(true);
    expect((splicedEl as { type: unknown }).type).not.toBe(
      (lookupEl as { type: unknown }).type
    );
  });
});
