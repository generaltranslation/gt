import { PassThrough } from 'node:stream';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const clack = vi.hoisted(() => ({
  text: vi.fn(),
  select: vi.fn(),
  confirm: vi.fn(),
  multiselect: vi.fn(),
  autocomplete: vi.fn(),
  autocompleteMultiselect: vi.fn(),
  isCancel: vi.fn(() => false),
  cancel: vi.fn(),
  log: {
    message: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    step: vi.fn(),
  },
  spinner: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    message: vi.fn(),
    isCancelled: false,
  })),
  progress: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    message: vi.fn(),
    advance: vi.fn(),
    isCancelled: false,
  })),
  intro: vi.fn(),
  outro: vi.fn(),
}));

vi.mock('@clack/prompts', () => clack);

describe('logging prompts', () => {
  let logging: typeof import('../logging.js');

  // The logger picks its format when the module loads, so pin it first.
  beforeAll(async () => {
    vi.stubEnv('GT_LOG_FORMAT', 'default');
    logging = await import('../logging.js');
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('searches locales through Clack autocomplete, ranking exact codes first', async () => {
    clack.autocompleteMultiselect.mockResolvedValueOnce(['es', 'fr']);
    const { promptLocaleList } = logging;

    await expect(
      promptLocaleList({ message: 'Locales?', defaultValue: ['es'] })
    ).resolves.toEqual(['es', 'fr']);

    const prompt = clack.autocompleteMultiselect.mock.calls[0]?.[0];
    expect(prompt).toMatchObject({ initialValues: ['es'], required: true });
    const options = prompt.options.call({
      userInput: 'fr',
      selectedValues: [],
    });
    // Clack hides options whose label does not match the search.
    expect(
      options.find((option: { label: string }) => option.label.includes('fr'))
    ).toMatchObject({ value: 'fr' });
    expect(
      prompt.options
        .call({ userInput: 'fren', selectedValues: [] })
        .some((option: { value: string }) => option.value === 'fr')
    ).toBe(true);
  });

  it('keeps customMapping aliases and typed or selected locale tags selectable', async () => {
    clack.autocomplete.mockResolvedValueOnce('french');
    const { promptLocale, getLocalePromptOptions } = logging;
    const customMapping = { french: { code: 'fr' } };

    await expect(
      promptLocale({ message: 'Default?', defaultValue: 'en', customMapping })
    ).resolves.toBe('french');

    const prompt = clack.autocomplete.mock.calls[0]?.[0];
    expect(prompt.initialValue).toBe('en');
    expect(prompt.options.call({ userInput: 'fren' })[0]).toMatchObject({
      value: 'french',
    });
    const values = (query: string, selected: string[] = []) =>
      getLocalePromptOptions(query, selected, customMapping).map(
        (option) => option.value
      );
    expect(values('zh-Hans-CN')).toContain('zh-Hans-CN');
    expect(values('not_a_locale')).not.toContain('not_a_locale');
    expect(values('', ['zh-Hans-CN'])).toContain('zh-Hans-CN');
  });

  // Drives the real Clack prompt through injected streams.
  async function withRealClack(
    prompt: 'text' | 'autocomplete' | 'autocompleteMultiselect'
  ) {
    const actual =
      await vi.importActual<typeof import('@clack/prompts')>('@clack/prompts');
    const input = new PassThrough();
    const output = new PassThrough();
    let rendered = '';
    output.on('data', (chunk) => (rendered += chunk));
    clack[prompt].mockImplementationOnce((options: never) =>
      (actual[prompt] as (options: object) => unknown)({
        ...(options as object),
        input,
        output,
      })
    );
    // Clack handles a keypress and renders within a few event-loop turns.
    const type = async (keys: string) => {
      input.write(keys);
      for (let turn = 0; turn < 5; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    return { type, rendered: () => rendered };
  }

  it('keeps the real single-locale prompt open until a locale is selected', async () => {
    const { type, rendered } = await withRealClack('autocomplete');
    const { promptLocale } = logging;
    let submitted: unknown = 'pending';
    const answer = promptLocale({ message: 'Default?' }).then((value) => {
      submitted = value;
      return value;
    });

    // Nothing is typed yet and no default is offered, so Enter takes no locale.
    await type('\r');
    expect(submitted).toBe('pending');

    // No option matches, so Enter submits nothing.
    await type('not_a_locale');
    await type('\r');
    expect(submitted).toBe('pending');
    expect(rendered()).toContain('No locale matches the search.');

    await type('\x15'); // Ctrl+U clears the search
    await type('french');
    await type('\r');
    await expect(answer).resolves.toBe('fr');
  });

  it('focuses the exact locale code after the search changes', async () => {
    // `af  Afrikaans` is focused first and also matches `f` and `fr`.
    const single = await withRealClack('autocomplete');
    const { promptLocale, promptLocaleList } = logging;
    const locale = promptLocale({ message: 'Default?' });
    await single.type('fr');
    await single.type('\r');
    await expect(locale).resolves.toBe('fr');

    const multi = await withRealClack('autocompleteMultiselect');
    const locales = promptLocaleList({ message: 'Locales?' });
    await multi.type('fr');
    await multi.type('\t');
    await multi.type('\r');
    await expect(locales).resolves.toEqual(['fr']);
  });

  it.each([undefined, { french: { code: 'fr' } }])(
    'prioritizes exact codes over overlapping custom defaults and aliases %j',
    async (customMapping) => {
      const { type } = await withRealClack('autocompleteMultiselect');
      const { promptLocaleList } = logging;
      const locales = promptLocaleList({
        message: 'Locales?',
        defaultValue: ['es', 'fr-MX'],
        customMapping,
      });
      await type('f');
      await type('r');
      await type('\t');
      await type('\r');
      await expect(locales).resolves.toEqual(['es', 'fr-MX', 'fr']);
    }
  );

  it.each(['fr-MX', 'french'])(
    'allows intentionally deselecting the exact custom option %s',
    async (value) => {
      const { type } = await withRealClack('autocompleteMultiselect');
      const { promptLocaleList } = logging;
      const locales = promptLocaleList({
        message: 'Locales?',
        defaultValue: ['es', value],
        customMapping: { french: { code: 'fr' } },
      });
      await type(value);
      await type('\t');
      await type('\r');
      await expect(locales).resolves.toEqual(['es']);
    }
  );

  it('preserves arrow navigation after an exact search', async () => {
    const { type } = await withRealClack('autocomplete');
    const { promptLocale } = logging;
    const locale = promptLocale({
      message: 'Default?',
      customMapping: { french: { code: 'fr' } },
    });
    await type('fr');
    await type('\x1b[B');
    await type('\r');
    await expect(locale).resolves.toBe('french');
  });

  it('submits existing multiselect choices with an unmatched search', async () => {
    const { type } = await withRealClack('autocompleteMultiselect');
    const { promptLocaleList } = logging;
    const locales = promptLocaleList({
      message: 'Locales?',
      defaultValue: ['es'],
    });
    await type('not_a_locale');
    await type('\r');
    await expect(locales).resolves.toEqual(['es']);
  });

  it('preselects custom locale defaults in the real multiselect', async () => {
    const { type } = await withRealClack('autocompleteMultiselect');
    const { promptLocaleList } = logging;
    const locales = promptLocaleList({
      message: 'Locales?',
      defaultValue: ['es', 'zh-Hans-CN'],
    });
    await type('\r');
    await expect(locales).resolves.toEqual(['es', 'zh-Hans-CN']);
  });

  it('accepts the suggested text default when Enter is pressed', async () => {
    const { type } = await withRealClack('text');
    const { promptText } = logging;
    const name = promptText({
      message: 'Project name?',
      defaultValue: 'my-app',
      validate: (value) => (value.trim() ? true : 'Enter a project name'),
    });
    await type('\r');
    await expect(name).resolves.toBe('my-app');
  });

  it('labels Vue, Svelte and React inline catalogs without conflating frameworks', async () => {
    const { logCollectedFiles } = logging;

    logCollectedFiles(
      [{ fileName: '__INTERNAL_GT_TEMPLATE_NAME__' }],
      2,
      'gt-vue'
    );
    expect(clack.log.message).toHaveBeenLastCalledWith(
      expect.stringContaining('<Vue Elements> (2)'),
      undefined
    );

    logCollectedFiles(
      [{ fileName: '__INTERNAL_GT_TEMPLATE_NAME__' }],
      4,
      'gt-svelte'
    );
    expect(clack.log.message).toHaveBeenLastCalledWith(
      expect.stringContaining('<Svelte Elements> (4)'),
      undefined
    );

    logCollectedFiles(
      [{ fileName: '__INTERNAL_GT_TEMPLATE_NAME__' }],
      3,
      'gt-react'
    );
    expect(clack.log.message).toHaveBeenLastCalledWith(
      expect.stringContaining('<React Elements> (3)'),
      undefined
    );
  });

  it('lists the translations a download would request with their output paths', () => {
    const { logTranslationsToRequest, stripAnsi } = logging;
    const template = '__INTERNAL_GT_TEMPLATE_NAME__';
    const lastMessage = () =>
      stripAnsi(vi.mocked(clack.log.message).mock.lastCall?.[0] as string);

    logTranslationsToRequest(
      [{ fileName: template }, { fileName: 'docs/guide.md' }],
      ['es', 'fr'],
      {
        es: {
          [template]: 'public/_gt/es.json',
          'docs/guide.md': 'es/guide.md',
        },
        fr: { 'docs/guide.md': 'fr/guide.md' },
      },
      'gt-vue'
    );
    expect(lastMessage()).toBe(
      'Translations that would be requested:\n' +
        '- <Vue Elements> (es) → public/_gt/es.json\n' +
        '- docs/guide.md (es) → es/guide.md\n' +
        '- docs/guide.md (fr) → fr/guide.md'
    );

    logTranslationsToRequest([{ fileName: 'docs/guide.md' }], ['es'], {});
    expect(lastMessage()).toBe('No translations would be requested.');
  });
});
