import { describe, expect, it } from 'vitest';
import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import {
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_HEADERS_PREFIX,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_LOCALE_HEADER,
  DEFAULT_SLOTS_CACHE_CONTROL,
} from 'gt-edge';
import type { GTSpliceDeliveryOptions } from '../../../config/pluginConfig';
import {
  hydrateSpliceDefaults,
  resolveSpliceConfig,
  type SpliceTranslationsState,
} from '../resolveSpliceConfig';
import {
  computeChunkId,
  formatSpliceHeader,
  replaceSlotPlaceholders,
  rewriteSpliceChunk,
} from '../rewriteSpliceChunk';
import {
  createSlotPlaceholder,
  formatPaddedSlotAccess,
} from '../slotPlaceholders';

const GT_CONFIG = {
  locales: ['en', 'fr', 'zh'],
  files: { gt: { output: '/tmp/_gt/[locale].json' } },
};
const VITE = { framework: 'vite', compileTimeHash: true };

async function createState(
  gtConfig: typeof GT_CONFIG & { defaultLocale?: string } = GT_CONFIG,
  options: GTSpliceDeliveryOptions = { mode: 'splice' }
): Promise<SpliceTranslationsState> {
  const state = resolveSpliceConfig(gtConfig, options, VITE);
  if ('error' in state) throw new Error(state.error);
  await hydrateSpliceDefaults(state);
  return state;
}

const HASH_A = '0123456789abcdef';
const HASH_B = '89abcdef01234567';
const HASH_C = 'fedcba9876543210';

describe('resolveSpliceConfig', () => {
  it("resolves the defaults, with gt-edge's", async () => {
    expect(await createState()).toMatchObject({
      defaultLocale: defaultDefaultLocale,
      targetLocales: ['fr', 'zh'],
      emit: 'runtime',
      hashStrategy: 'chunk',
      routing: 'cookie',
      documents: 'spa',
      cookieName: defaultLocaleCookieName,
      enableI18nCookieName: defaultEnableI18nCookieName,
      liveSwitchCallee: DEFAULT_LIVE_SWITCH_CALLEE,
      edge: {
        chunkPrefix: DEFAULT_CHUNK_PREFIX,
        headersPrefix: DEFAULT_HEADERS_PREFIX,
        localeHeader: DEFAULT_LOCALE_HEADER,
        headerDeclaration: DEFAULT_HEADER_DECLARATION,
        liveSwitch: {
          callee: DEFAULT_LIVE_SWITCH_CALLEE,
          slotsPrefix: `${DEFAULT_CHUNK_PREFIX}/slots`,
          switchPath: `${DEFAULT_CHUNK_PREFIX}/switch`,
          maxBatch: DEFAULT_LIVE_SWITCH_MAX_BATCH,
          slotsCacheControl: DEFAULT_SLOTS_CACHE_CONTROL,
        },
      },
    });
  });

  it('keeps the options it is given', async () => {
    const state = await createState(
      { ...GT_CONFIG, defaultLocale: 'fr', locales: ['fr', 'en-GB'] },
      {
        mode: 'splice',
        emit: 'static',
        hashStrategy: 'locale',
        chunkPrefix: '/l',
        headersPrefix: '/h',
        routing: 'path',
        documents: false,
        cookieName: 'lang',
        enableI18nCookieName: 'app.i18n',
        localeHeader: 'x-lang',
        liveSwitch: {
          callee: '__customSlots',
          slotsPrefix: '/custom-slots',
          switchPath: '/custom-switch',
          maxBatch: 40,
          slotsCacheControl: 'no-cache',
        },
      }
    );
    expect(state).toMatchObject({
      defaultLocale: 'fr',
      targetLocales: ['en-GB'],
      emit: 'static',
      hashStrategy: 'locale',
      routing: 'path',
      documents: false,
      cookieName: 'lang',
      enableI18nCookieName: 'app.i18n',
      liveSwitchCallee: '__customSlots',
      edge: {
        chunkPrefix: '/l',
        headersPrefix: '/h',
        localeHeader: 'x-lang',
        headerDeclaration: DEFAULT_HEADER_DECLARATION,
        liveSwitch: {
          callee: '__customSlots',
          slotsPrefix: '/custom-slots',
          switchPath: '/custom-switch',
          maxBatch: 40,
          slotsCacheControl: 'no-cache',
        },
      },
    });
  });

  it('disables live switching when liveSwitch is false', async () => {
    const state = await createState(GT_CONFIG, {
      mode: 'splice',
      liveSwitch: false,
    });
    expect(state.liveSwitchOptions).toBe(null);
    expect(state.liveSwitchCallee).toBe(null);
    expect(state.edge?.liveSwitch).toBe(null);
  });

  it.each([
    [{ framework: 'webpack', compileTimeHash: true }, GT_CONFIG, 'webpack'],
    [
      { framework: 'vite', compileTimeHash: false },
      GT_CONFIG,
      'compileTimeHash',
    ],
    [VITE, { ...GT_CONFIG, files: {} }, 'files.gt.output'],
    [VITE, { ...GT_CONFIG, locales: ['en'] }, 'no locale other'],
  ])('fails for %o', (build, gtConfig, reason) => {
    const state = resolveSpliceConfig(gtConfig, { mode: 'splice' }, build);
    expect(state).toEqual({ error: expect.stringContaining(reason) });
  });

  it('fails once the build starts for a locale gt-edge cannot serve', async () => {
    await expect(
      createState({ ...GT_CONFIG, locales: ['en', 'fr_FR'] })
    ).rejects.toThrow('"fr_FR" cannot be part of a URL');
  });

  it.each([
    [{ callee: '123bad' }, 'valid JavaScript identifier'],
    [{ callee: '' }, 'valid JavaScript identifier'],
    [{ callee: 'foo-bar' }, 'valid JavaScript identifier'],
    [{ callee: 'class' }, 'reserved JavaScript keyword'],
    [{ callee: 'default' }, 'reserved JavaScript keyword'],
    [{ callee: 'await' }, 'reserved JavaScript keyword'],
    [{ callee: 'eval' }, 'reserved JavaScript keyword'],
    [{ callee: '__gt' }, 'reserved splice runtime identifier'],
    [{ callee: '__gtLive' }, 'reserved splice runtime identifier'],
    [{ callee: '__gtR' }, 'reserved splice runtime identifier'],
    [{ callee: '__gtL' }, 'reserved splice runtime identifier'],
    [{ maxBatch: 0 }, 'positive integer'],
    [{ maxBatch: -5 }, 'positive integer'],
    [{ maxBatch: 1.5 }, 'positive integer'],
  ])('fails for invalid liveSwitch option %o', (liveSwitch, reason) => {
    const state = resolveSpliceConfig(
      GT_CONFIG,
      { mode: 'splice', liveSwitch },
      VITE
    );
    expect(state).toEqual({ error: expect.stringContaining(reason) });
  });
});

describe('slot placeholders', () => {
  it('pads a slot access to the length of the quoted placeholder', () => {
    const quoted = JSON.stringify(createSlotPlaceholder(HASH_A));
    expect(quoted).toHaveLength(27);
    expect(formatPaddedSlotAccess(3, quoted.length)).toBe(
      '__gt[3]                    '
    );
    expect(formatPaddedSlotAccess(12, 27)).toHaveLength(27);
  });
});

describe('rewriteSpliceChunk', () => {
  const placeholder = (hash: string, quote = '"') =>
    `${quote}${createSlotPlaceholder(hash)}${quote}`;
  const CODE = [
    `render(${placeholder(HASH_C)}, a);`,
    `t({ $_tree: ${placeholder(HASH_A, "'")}, $_spliced: true });`,
    `jsx(T, { _spliced: ${placeholder(HASH_B, '`')} }); x(${placeholder(HASH_C)});`,
  ].join('\n');

  function record(state: SpliceTranslationsState, order: string[]) {
    const values: Record<string, unknown> = {
      [HASH_A]: ['Save'],
      [HASH_B]: null,
      [HASH_C]: 'Hello',
    };
    for (const hash of order) {
      state.slots.set(hash, {
        hash,
        kind: values[hash] === null ? 'jsx' : 'tree',
        defaultValue: values[hash],
      });
    }
  }

  it('writes the live-switch header by default and keeps every column', async () => {
    const state = await createState();
    record(state, [HASH_A, HASH_B, HASH_C]);
    const rewritten = rewriteSpliceChunk(CODE, 'assets/a.js', state)!;
    const [header, ...lines] = rewritten.split('\n');
    const id = computeChunkId([HASH_A, HASH_B, HASH_C]);
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(header).toBe(
      `const __gt=__gtM("${id}","en",[["Save"],null,"Hello"]);`
    );
    expect(lines.map((line) => line.length)).toEqual(
      CODE.split('\n').map((line) => line.length)
    );
    expect(lines.join('\n')).toBe(
      [
        'render(__gt[2]                    , a);',
        't({ $_tree: __gt[0]                    , $_spliced: true });',
        'jsx(T, { _spliced: __gt[1]                     }); x(__gt[2]                    );',
      ].join('\n')
    );
    expect(state.chunkSlots.get('assets/a.js')).toEqual([
      HASH_A,
      HASH_B,
      HASH_C,
    ]);
  });

  it('writes a plain array header when liveSwitch is false', async () => {
    const state = await createState(GT_CONFIG, {
      mode: 'splice',
      liveSwitch: false,
    });
    record(state, [HASH_A, HASH_B, HASH_C]);
    const rewritten = rewriteSpliceChunk(CODE, 'assets/a.js', state)!;
    const [header] = rewritten.split('\n');
    expect(header).toBe('const __gt=[["Save"],null,"Hello"];');
  });

  it('numbers the slots by hash, whatever order they were recorded in', async () => {
    const first = await createState();
    record(first, [HASH_C, HASH_B, HASH_A]);
    const second = await createState();
    record(second, [HASH_B, HASH_A, HASH_C]);
    expect(rewriteSpliceChunk(CODE, 'a.js', first)).toBe(
      rewriteSpliceChunk(CODE, 'a.js', second)
    );
    expect(first.chunkSlots).toEqual(second.chunkSlots);
  });

  it('ignores unrecorded placeholders and defaults missing slots in formatSpliceHeader to null', async () => {
    const state = await createState();
    const id = computeChunkId([HASH_A, HASH_B, HASH_C]);
    expect(replaceSlotPlaceholders(CODE, 'a.js', state)).toBe(null);
    expect(formatSpliceHeader(state, [HASH_A, HASH_B, HASH_C])).toBe(
      `const __gt=__gtM("${id}","en",[null,null,null]);\n`
    );
  });

  it('skips placeholders inside comments and quoted object property keys', async () => {
    const state = await createState();
    record(state, [HASH_A]);
    const token = placeholder(HASH_A);
    const source = [
      `// ${token}`,
      `/* ${token} */`,
      `const obj = { ${token}: 1, val: ${token} };`,
    ].join('\n');
    const rewritten = replaceSlotPlaceholders(source, 'a.js', state)!;
    const lines = rewritten.code.split('\n');
    expect(lines[0]).toBe(`// ${token}`);
    expect(lines[1]).toBe(`/* ${token} */`);
    expect(lines[2]).toContain(`${token}: 1`);
    expect(lines[2]).toContain('val: __gt[0]');
  });

  it('replaces placeholders that follow regex literals containing quotes or double slashes', async () => {
    const state = await createState();
    record(state, [HASH_A]);
    const token = placeholder(HASH_A);
    const source = [
      'const isQuote = /"/;',
      "const stripped = x.replace(/'/g, 'x');",
      'const slashes = /\\/\\//;',
      `const msg = t({ $_tree: ${token}, $_spliced: true });`,
    ].join('\n');
    const rewritten = replaceSlotPlaceholders(source, 'a.js', state);
    expect(rewritten).not.toBe(null);
    expect(rewritten!.code).toContain('$_tree: __gt[0]');
    expect(rewritten!.code).not.toContain(token);
  });

  it('escapes line separators, which would end the header line', async () => {
    const state = await createState();
    const id = computeChunkId([HASH_A]);
    state.slots.set(HASH_A, {
      hash: HASH_A,
      kind: 'tree',
      defaultValue: 'a b c\nd',
    });
    expect(
      replaceSlotPlaceholders(placeholder(HASH_A), 'a.js', state)?.headerLine
    ).toBe(`const __gt=__gtM("${id}","en",["a\\u2028b\\u2029c\\nd"]);\n`);
  });

  it('leaves a chunk without placeholders', async () => {
    expect(
      rewriteSpliceChunk('x("@gt/slot:nothex")', 'a.js', await createState())
    ).toBe(null);
  });
});
