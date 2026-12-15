import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { withGTConfig } from '../../../config';

function fixture() {
  const projectDir = mkdtempSync(join(tmpdir(), 'gt-hash-manifest-'));
  onTestFinished(() => rmSync(projectDir, { recursive: true, force: true }));
  const distDir = join(projectDir, 'custom-dist');
  const chunks = join(distDir, 'static/chunks');
  const output = join(distDir, 'server/gt-chunk-hashes.json');
  mkdirSync(join(chunks, 'app'), { recursive: true });
  return { projectDir, distDir, chunks, output };
}

const options = {
  defaultLocale: 'en',
  experimentalCompilerOptions: { type: 'swc', generateHashManifest: true },
} as const;

it('leaves the Next compiler and existing hook alone by default', () => {
  const compiler = { runAfterProductionCompile: vi.fn() };
  const result = withGTConfig({ compiler }, { defaultLocale: 'en' });
  expect(result.compiler).toBe(compiler);
  expect(withGTConfig({}, { defaultLocale: 'en' }).compiler).toBeUndefined();
});

it.each([
  [{}, false],
  [{ generateHashManifest: false }, false],
  [{ generateHashManifest: true }, true],
  [{ generateHashManifest: true, compileTimeHash: false }, false],
] as const)('sets the SWC tag marker for %j to %s', (flags, enabled) => {
  const config = withGTConfig(
    {},
    {
      defaultLocale: 'en',
      experimentalCompilerOptions: { type: 'swc', ...flags },
    }
  );
  expect(config.experimental?.swcPlugins?.at(-1)?.[1]).toHaveProperty(
    'markTranslationTags',
    enabled
  );
});

it('writes one sorted manifest for the browser chunks and composes with the existing hook', async () => {
  const { projectDir, distDir, chunks, output } = fixture();
  const client = join(chunks, 'app/page.js');
  const code =
    'const x = (0,r.jsx)(a.T,{_hash:"1111111111111111",children:"Hello"});';
  writeFileSync(client, code);
  writeFileSync(
    join(chunks, 'lazy.mjs'),
    'const s = t({$_hash:"2222222222222222"})`Save`;'
  );
  writeFileSync(join(chunks, 'empty.js'), 'export const value = 42;');
  writeFileSync(join(chunks, 'page.js.map'), code);
  mkdirSync(join(distDir, 'server/chunks'), { recursive: true });
  writeFileSync(join(distDir, 'server/chunks/app.js'), code);
  const previous = vi.fn(async () => {
    expect(existsSync(output)).toBe(true);
  });
  const config = withGTConfig(
    { compiler: { removeConsole: true, runAfterProductionCompile: previous } },
    options
  );
  expect(config.compiler?.removeConsole).toBe(true);
  expect(config.experimental?.swcPlugins?.at(-1)?.[1]).not.toHaveProperty(
    'generateHashManifest'
  );
  expect(
    JSON.parse(config.env!.NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS!)
  ).not.toHaveProperty('generateHashManifest');
  expect(
    JSON.parse(config.env!._GENERALTRANSLATION_I18N_CONFIG_PARAMS!)
      .experimentalCompilerOptions
  ).not.toHaveProperty('generateHashManifest');
  const metadata = { projectDir, distDir: 'custom-dist' };
  await config.compiler!.runAfterProductionCompile!(metadata);
  expect(previous).toHaveBeenCalledExactlyOnceWith(metadata);
  expect(readFileSync(client, 'utf8')).toBe(code);
  expect(JSON.parse(readFileSync(output, 'utf8'))).toEqual({
    'static/chunks/app/page.js': [
      { hash: '1111111111111111', type: 'T_COMPONENT' },
    ],
    'static/chunks/empty.js': [],
    'static/chunks/lazy.mjs': [
      { hash: '2222222222222222', type: 'T_FUNCTION' },
    ],
  });
  rmSync(client);
  await config.compiler!.runAfterProductionCompile!(metadata);
  expect(JSON.parse(readFileSync(output, 'utf8'))).not.toHaveProperty(
    'static/chunks/app/page.js'
  );
});

it('writes an empty manifest without masking failures from an application hook', async () => {
  const { projectDir, distDir, output } = fixture();
  const error = new Error('application hook');
  const config = withGTConfig(
    {
      compiler: {
        runAfterProductionCompile: async () => {
          throw error;
        },
      },
    },
    options
  );
  await expect(
    config.compiler!.runAfterProductionCompile!({ projectDir, distDir })
  ).rejects.toBe(error);
  expect(readFileSync(output, 'utf8')).toBe('{}');
});

it('names the broken chunk instead of writing a partial manifest', async () => {
  const { projectDir, distDir, chunks, output } = fixture();
  writeFileSync(join(chunks, 'app/broken.js'), 't({$_hash:"1111111111111111"');
  const config = withGTConfig({}, options);
  await expect(
    config.compiler!.runAfterProductionCompile!({ projectDir, distDir })
  ).rejects.toThrow('static/chunks/app/broken.js');
  expect(existsSync(output)).toBe(false);
});
