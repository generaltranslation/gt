import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchBlood } from '../../blood/generate/watch.js';
import { readBloodMessages } from '../../blood/parse/readBloodMessages.js';
import { generateSettings } from '../../config/generateSettings.js';
import { logger } from '../../console/logger.js';
import { promptConfirm } from '../../console/logging.js';
import { BLOOD_CONFIG_SCHEMA_URL } from '../../utils/constants.js';
import { main } from '../../index.js';

vi.mock('../../console/logging.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../console/logging.js')>()),
  promptConfirm: vi.fn(),
  logErrorAndExit(message: string): never {
    throw new Error(message);
  },
}));

describe('Blood CLI onboarding', () => {
  const cwd = process.cwd();
  const argv = process.argv;
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(tmpdir(), 'gt-blood-cli-'));
    process.chdir(root);
    // Protect the runner's arguments if main() appends the default command.
    process.argv = [...argv];
    fs.writeFileSync('package.blood', 'Package { deps: [Dep { name: "gt" }] }');
  });

  afterEach(() => {
    logger.setQuiet(false);
    process.argv = argv;
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  });

  function program() {
    const cli = new Command().exitOverride();
    main(cli);
    return cli;
  }

  function run(...args: string[]) {
    return program().parseAsync(['--quiet', ...args], { from: 'user' });
  }

  it('requires explicit FFI permission before adding the SDK to a fresh project', async () => {
    const manifest = 'Package { name: "demo", deps: [] }';
    fs.writeFileSync('package.blood', manifest);
    await expect(
      run(
        'init',
        '--no-interactive',
        '--default-locale',
        'en',
        '--locales',
        'es'
      )
    ).rejects.toThrow(/--allow-ffi/);
    expect(fs.readFileSync('package.blood', 'utf8')).toBe(manifest);
    expect(fs.readdirSync('.')).toEqual(['package.blood']);
  });

  it.each([
    [['!!!'], /not a valid locale/],
    [['es', 'ES'], /separate catalog/],
  ] as const)(
    'rejects %j before installing the SDK',
    async (locales, error) => {
      fs.writeFileSync('package.blood', 'Package { name: "demo", deps: [] }');
      await expect(
        run(
          'init',
          '--allow-ffi',
          '--default-locale',
          'en',
          '--locales',
          ...locales
        )
      ).rejects.toThrow(error);
      expect(fs.readdirSync('.')).toEqual(['package.blood']);
    }
  );

  it('leaves the project untouched when native access is declined', async () => {
    const manifest = 'Package { name: "demo", deps: [] }';
    fs.writeFileSync('package.blood', manifest);
    const stdin = process.stdin.isTTY;
    const stdout = process.stdout.isTTY;
    try {
      process.stdin.isTTY = process.stdout.isTTY = true;
      vi.mocked(promptConfirm).mockResolvedValueOnce(false);
      await expect(run('init')).rejects.toThrow(/installation declined/);
      expect(promptConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ defaultValue: false })
      );
    } finally {
      process.stdin.isTTY = stdin;
      process.stdout.isTTY = stdout;
    }
    expect(fs.readFileSync('package.blood', 'utf8')).toBe(manifest);
    expect(fs.readdirSync('.')).toEqual(['package.blood']);
  });

  it('keeps the config intact when the Blood package manager cannot run', async () => {
    const existing = JSON.stringify({ defaultLocale: 'en', locales: ['es'] });
    fs.writeFileSync('gt.config.json', existing);
    fs.writeFileSync('package.blood', 'Package { name: "demo", deps: [] }');
    vi.stubEnv('PATH', root);
    try {
      await expect(
        run('init', '--allow-ffi', '--locales', 'fr')
      ).rejects.toThrow(/blood pkg add/);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(fs.readFileSync('gt.config.json', 'utf8')).toBe(existing);
    expect(fs.existsSync('package.lock')).toBe(false);
  });

  it('initializes a Blood-only app and compiles its first message offline', async () => {
    fs.writeFileSync('main.blood', 't"Save"');
    const end = vi.spyOn(logger, 'endCommand');
    try {
      await run('init', '--default-locale', 'en', '--locales', 'es');
      expect(end).toHaveBeenCalledWith(
        expect.stringContaining('provide { t.Intl }')
      );
      expect(end).toHaveBeenCalledWith(
        expect.stringContaining('t.set_locale("es")')
      );
    } finally {
      end.mockRestore();
    }
    expect(JSON.parse(fs.readFileSync('gt.config.json', 'utf8'))).toMatchObject(
      {
        $schema: BLOOD_CONFIG_SCHEMA_URL,
        defaultLocale: 'en',
        locales: ['es'],
        files: { gt: { output: 'translations/[locale].json' } },
      }
    );
    expect(fs.readdirSync('.').sort()).toEqual([
      'gt.config.json',
      'main.blood',
      'package.blood',
    ]);
    await run('blood');
    expect(fs.readFileSync('gt_generated.blood', 'utf8')).toContain('Save');
    await run('blood', '--check');
  });

  it('leaves both catalogs intact after an empty scan', async () => {
    await run('init', '--default-locale', 'en', '--locales', 'es');
    fs.mkdirSync('translations');
    for (const locale of ['en', 'es'])
      fs.writeFileSync(
        `translations/${locale}.json`,
        JSON.stringify({ label: locale })
      );
    await expect(
      run('generate', '--src', 'missing/**/*.blood')
    ).rejects.toThrow(/No Blood messages/);
    for (const locale of ['en', 'es'])
      expect(fs.readFileSync(`translations/${locale}.json`, 'utf8')).toBe(
        JSON.stringify({ label: locale })
      );
  });

  it.each(['generate', 'download', 'translate'])(
    'rejects overlapping paths before %s',
    async (command) => {
      fs.writeFileSync('main.blood', 't"Save"');
      fs.writeFileSync('es.json', '{"label":"Guardar"}');
      fs.writeFileSync(
        'gt.config.json',
        JSON.stringify({
          defaultLocale: 'en',
          locales: ['es'],
          files: { gt: { output: 'es.json' } },
        })
      );
      await expect(run(command)).rejects.toThrow(/files.gt.output/);
      expect(fs.readFileSync('es.json', 'utf8')).toBe('{"label":"Guardar"}');
    }
  );

  it('uses the native source root without scanning child packages or JS dictionaries', async () => {
    fs.writeFileSync(
      'package.blood',
      'Package { src: "src", deps: [Dep { name: "gt" }] }'
    );
    fs.mkdirSync('src/child', { recursive: true });
    fs.writeFileSync('src/child/package.blood', 'Package { name: "child" }');
    fs.writeFileSync('src/child/main.blood', 't"Nested"');
    fs.writeFileSync('unrelated.blood', 't"Outside"');
    fs.writeFileSync('src/test_results.blood', 't"Results"');
    fs.writeFileSync(
      'dictionary.js',
      'throw new Error("unexpected JS import")'
    );
    await run('init', '--default-locale', 'en', '--locales', 'es');
    await run('validate');
    await run('generate');
    expect(
      Object.values(JSON.parse(fs.readFileSync('translations/en.json', 'utf8')))
    ).toEqual(['Results']);
    await run('blood');
    expect(fs.readFileSync('src/gt_generated.blood', 'utf8')).toContain(
      '"Results"'
    );
    expect(fs.existsSync('gt_generated.blood')).toBe(false);
  });

  it('includes a workspace.blood module in strict checks and generated catalogs', async () => {
    fs.writeFileSync(
      'package.blood',
      'Package { src: "src", deps: [Dep { name: "gt" }] }'
    );
    fs.mkdirSync('src');
    fs.writeFileSync('src/main.blood', 't"Hello"');
    await run('init', '--default-locale', 'en', '--locales', 'es');
    await run('generate');
    await run('blood', '--strict');
    fs.writeFileSync('src/workspace.blood', 't"Welcome"');
    await expect(run('blood', '--strict', '--check')).rejects.toThrow(
      /workspace\.blood:1.*Missing es translation/
    );
    await run('generate', '--src', 'src/**/*.blood');
    await run('blood', '--strict');
    expect(fs.readFileSync('src/gt_generated.blood', 'utf8')).toContain(
      '"Welcome"'
    );
  });

  it('watches source and target files and recovers from a broken edit', async () => {
    await run('init', '--default-locale', 'en', '--locales', 'es');
    const settings = await generateSettings({ config: 'gt.config.json' });
    const source = (text: string) => fs.writeFileSync('main.blood', text);
    const generated = () => fs.readFileSync('gt_generated.blood', 'utf8');
    const log = vi.spyOn(logger, 'error');
    const abort = new AbortController();
    source('t"Save"');
    const watching = watchBlood(settings, false, abort.signal);
    try {
      await vi.waitFor(() => expect(generated()).toContain('"Save"'), {
        timeout: 3000,
      });
      source('t"Print');
      await vi.waitFor(() => expect(log).toHaveBeenCalled(), { timeout: 3000 });
      expect(generated()).toContain('"Save"');
      source(
        't"${t.Plural { n,\n  one: label, other: t.part"${t.COUNT} files" }}"'
      );
      await vi.waitFor(
        () =>
          expect(log).toHaveBeenCalledWith(
            expect.stringMatching(
              /^main\.blood \(2:8\).*literal string.*t\.part/
            )
          ),
        { timeout: 3000 }
      );
      expect(generated()).toContain('"Save"');
      source('t"Total ${t.currency(cost, code)}"');
      await vi.waitFor(
        () =>
          expect(log).toHaveBeenCalledWith(
            expect.stringMatching(
              /^main\.blood \(1:28\).*literal ISO currency code.*gt\.currency/
            )
          ),
        { timeout: 3000 }
      );
      expect(generated()).toContain('"Save"');
      source('t"Print"');
      await vi.waitFor(() => expect(generated()).toContain('"Print"'), {
        timeout: 3000,
      });
      await run('generate', '--source-only');
      const hash = Object.keys(
        JSON.parse(fs.readFileSync('translations/en.json', 'utf8'))
      )[0]!;
      fs.writeFileSync(
        'translations/es.json',
        JSON.stringify({ [hash]: 'Imprimir' })
      );
      await vi.waitFor(() => expect(generated()).toContain('"Imprimir"'), {
        timeout: 3000,
      });
    } finally {
      abort.abort();
      await watching;
      log.mockRestore();
    }
  });

  it('reports external source globs before starting a partial watch', async () => {
    await run('init', '--default-locale', 'en', '--locales', 'es');
    await expect(
      run('blood', '--watch', '--src', '../shared/**/*.blood')
    ).rejects.toThrow(/--watch cannot track src/);
  });

  it('watches shared catalogs created and replaced outside the app', async () => {
    fs.mkdirSync('app');
    fs.renameSync('package.blood', 'app/package.blood');
    process.chdir('app');
    fs.writeFileSync('main.blood', 't"Save"');
    const settings = await generateSettings({}, undefined, {
      resolvedConfig: {
        defaultLocale: 'en',
        locales: ['es'],
        files: { gt: { output: '../translations/[locale].json' } },
      },
    });
    const [message] = await readBloodMessages();
    const hash = message!.update.metadata.hash!;
    const waitForText = (text: string) =>
      vi.waitFor(
        () =>
          expect(fs.readFileSync('gt_generated.blood', 'utf8')).toContain(text),
        { timeout: 3000 }
      );
    const abort = new AbortController();
    const watching = watchBlood(settings, false, abort.signal);
    try {
      await waitForText('"Save"');
      fs.mkdirSync('../translations');
      const target = '../translations/es.json';
      fs.writeFileSync(target, JSON.stringify({ [hash]: 'Guardar' }));
      await waitForText('"Guardar"');
      fs.writeFileSync(target + '.tmp', JSON.stringify({ [hash]: 'Salvar' }));
      fs.renameSync(target + '.tmp', target);
      await waitForText('"Salvar"');
    } finally {
      abort.abort();
      await watching;
    }
  });

  it('reuses existing locales and custom paths and updates only requested settings', async () => {
    const existing = {
      $schema: './schema.json',
      defaultLocale: 'en',
      locales: ['es'],
      src: ['ui/**/*.blood'],
      files: { gt: { output: 'i18n/[locale]/messages.json', publish: false } },
    };
    const text = JSON.stringify(existing, null, '\t');
    fs.writeFileSync('custom.json', text);
    await run('init', '-c', 'custom', '--no-interactive');
    expect(fs.readFileSync('custom.json', 'utf8')).toBe(text);
    await run('configure', '-c', 'custom', '--locales', 'fr', 'it');
    expect(JSON.parse(fs.readFileSync('custom.json', 'utf8'))).toEqual({
      ...existing,
      locales: ['fr', 'it'],
    });
    await run(
      'configure',
      '-c',
      'custom',
      '--translations-dir',
      'locales',
      '--src',
      'main.blood'
    );
    expect(JSON.parse(fs.readFileSync('custom.json', 'utf8'))).toEqual({
      ...existing,
      locales: ['fr', 'it'],
      src: ['main.blood'],
      files: {
        gt: { output: 'locales/[locale].json', publish: false },
      },
    });
  });

  it.each([
    ['invalid JSON', '{', /valid JSON/],
    [
      'a broken output path',
      '{"files":{"gt":{"output":"all.json"}}}',
      /files.gt.output/,
    ],
  ] as const)('leaves %s untouched', async (_description, text, error) => {
    fs.writeFileSync('gt.config.json', text);
    await expect(
      run('init', '--default-locale', 'en', '--locales', 'es')
    ).rejects.toThrow(error);
    expect(fs.readFileSync('gt.config.json', 'utf8')).toBe(text);
  });

  it('reports missing locales before writing any files', async () => {
    await expect(run('init', '--no-interactive')).rejects.toThrow(
      /--default-locale, --locales/
    );
    expect(fs.existsSync('gt.config.json')).toBe(false);
  });

  it('validates locale changes before updating a project', async () => {
    const text = JSON.stringify({ defaultLocale: 'en', locales: ['es'] });
    fs.writeFileSync('gt.config.json', text);
    await expect(run('configure', '--locales', '!!!')).rejects.toThrow(
      /not a valid locale/
    );
    expect(fs.readFileSync('gt.config.json', 'utf8')).toBe(text);
  });

  it('rejects locales that would orphan the embedded subset', async () => {
    const text = JSON.stringify({
      defaultLocale: 'en',
      locales: ['es'],
      blood: { locales: ['es'] },
    });
    fs.writeFileSync('gt.config.json', text);
    await expect(run('configure', '--locales', 'fr')).rejects.toThrow(
      /Unknown blood\.locales target "es"/
    );
    expect(fs.readFileSync('gt.config.json', 'utf8')).toBe(text);
  });

  it('limits help to flags relevant to Blood', () => {
    const commands = program().commands;
    for (const name of [
      'init',
      'configure',
      'blood',
      'stage',
      'translate',
      'generate',
      'validate',
    ]) {
      const help = commands
        .find((entry) => entry.name() === name)!
        .helpInformation();
      expect(help).toContain('**/*.blood');
      expect(help).not.toMatch(
        /--tsconfig|--dictionary|--react-setup|--extraction-cache/
      );
    }
  });
});
