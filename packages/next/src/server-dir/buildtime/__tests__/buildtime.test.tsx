import { isValidElement, type ReactNode } from 'react';
import { initializeI18nConfig } from 'gt-i18n/internal';
import {
  setReactI18nCache,
  type ReactI18nCache,
} from '@generaltranslation/react-core/pure';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Num } from '../../../variables/Num';

const { mockGetRequestConditions, mockRscT } = vi.hoisted(() => ({
  mockGetRequestConditions: vi.fn(),
  mockRscT: vi.fn(),
}));

vi.mock(
  '@generaltranslation/react-core/components-rsc',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@generaltranslation/react-core/components-rsc')
      >();
    mockRscT.mockImplementation(actual.T);
    return { ...actual, T: mockRscT };
  }
);

// gt-react's react-server entry exports these RSC variable components.
vi.mock(
  'gt-react',
  () => import('@generaltranslation/react-core/components-rsc')
);

vi.mock('../../../request/getRequestConditions', () => ({
  getRequestConditions: mockGetRequestConditions,
}));

type TestGlobal = typeof globalThis & { __generaltranslation?: unknown };

const lookupTranslation = vi.fn();

/** Renders a server component tree to its text, awaiting async components. */
async function renderToText(
  node: ReactNode | Promise<ReactNode>
): Promise<string> {
  const resolved = await node;
  if (resolved == null || typeof resolved === 'boolean') return '';
  if (typeof resolved === 'string' || typeof resolved === 'number') {
    return String(resolved);
  }
  if (Array.isArray(resolved)) {
    return (await Promise.all(resolved.map(renderToText))).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(resolved)) {
    return typeof resolved.type === 'function'
      ? renderToText(
          (resolved.type as (props: unknown) => ReactNode)(resolved.props)
        )
      : renderToText(resolved.props.children);
  }
  throw new Error(`Cannot render ${String(resolved)}`);
}

describe('buildtime translation helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    initializeI18nConfig({
      defaultLocale: 'en-US',
      locales: ['en-US', 'de-DE'],
    });
    setReactI18nCache({
      getLookupTranslation: async () => lookupTranslation,
    } as unknown as ReactI18nCache);
    mockGetRequestConditions.mockResolvedValue({ _locale: 'de-DE' });
  });

  it('T passes request conditions to the RSC T', async () => {
    mockRscT.mockResolvedValueOnce('Bonjour');
    const { T } = await import('../T');

    await expect(T({ children: 'Hello', id: 'greeting' })).resolves.toBe(
      'Bonjour'
    );

    expect(mockRscT).toHaveBeenCalledWith({
      children: 'Hello',
      id: 'greeting',
      _locale: 'de-DE',
    });
    expect(T._gtt).toEqual({ kind: 'translate' });
  });

  it.each([
    ['the source locale without a translation', undefined, 'Total: 1,234.5'],
    [
      'the request locale with a translation',
      { t: 'C1', i: 1, c: ['Summe: ', { i: 2, v: 'n' }] },
      'Summe: 1.234,5',
    ],
  ])('T formats a variable in %s', async (_, translation, expected) => {
    lookupTranslation.mockReturnValue(translation);
    const { T } = await import('../T');

    await expect(
      renderToText(
        T({
          children: (
            <>
              Total: <Num>{1234.5}</Num>
            </>
          ),
        })
      )
    ).resolves.toBe(expected);
    expect(mockGetRequestConditions).toHaveBeenCalledOnce();
  });

  it('a standalone Num formats in the request locale', async () => {
    await expect(renderToText(Num({ children: 1234.5 }))).resolves.toBe(
      '1.234,5'
    );
  });
});
