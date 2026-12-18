import { join } from 'node:path';
import { build, type Rollup } from 'vite';
import { describe, expect, it } from 'vitest';
import { packagesDir } from '../server/workspace.ts';

// Only the ICU string parser contains this error code.
const PARSER_MARKER = 'UNMATCHED_CLOSING_TAG';
// A header only the API client sends.
const API_CLIENT_MARKER = 'gt-api-version';

// Framework peers stay external; GT packages and their dependencies are inlined.
const PEER =
  /^(react|react-dom|react-native|next|server-only|vite|vue|@tanstack\/.*)(\/|$)/;

const fixturesDir = join(import.meta.dirname, 'fixtures/no-parser');

/**
 * Bundles an entry with every non-peer dependency inlined. `all` is the code
 * of every chunk; `initial` leaves out what only a dynamic import loads.
 */
async function bundle(
  entry: string,
  conditions?: string[]
): Promise<{ all: string; initial: string }> {
  const result = await build({
    configFile: false,
    // Library mode leaves NODE_ENV to the consumer, unlike an app build.
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
    ...(conditions && { resolve: { conditions } }),
    build: {
      write: false,
      minify: false,
      sourcemap: false,
      lib: { entry, formats: ['es'], fileName: 'bundle' },
      rolldownOptions: { external: (id) => PEER.test(id) },
    },
  });
  const outputs = (
    Array.isArray(result) ? result : [result]
  ) as Rollup.RollupOutput[];
  const chunks = outputs
    .flatMap((output) => output.output)
    .filter((chunk) => chunk.type === 'chunk');
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const initial = new Set<Rollup.OutputChunk>();
  const visit = (chunk: Rollup.OutputChunk | undefined) => {
    if (!chunk || initial.has(chunk)) return;
    initial.add(chunk);
    for (const name of chunk.imports) visit(byName.get(name));
  };
  for (const chunk of chunks) if (chunk.isEntry) visit(chunk);
  const codeOf = (list: Iterable<Rollup.OutputChunk>) =>
    Array.from(list, (chunk) => chunk.code).join('\n');
  return { all: codeOf(chunks), initial: codeOf(initial) };
}

describe('gt-i18n bundle', () => {
  it('does not include the ICU string parser', async () => {
    const parser = await bundle(join(packagesDir, 'icu/dist/parser.mjs'));
    expect(parser.all).toContain(PARSER_MARKER);
    const { all, initial } = await bundle(
      join(packagesDir, 'i18n/dist/index.mjs')
    );
    expect(all).toContain(API_CLIENT_MARKER);
    expect(initial).not.toContain(API_CLIENT_MARKER);
    expect(all).toContain('gt-i18n.placeholder');
    expect(all).not.toContain(PARSER_MARKER);
  });
});

describe('gt-i18n/internal/string bundle', () => {
  it('keeps the ICU string parser out of the string encoding helpers', async () => {
    const { all } = await bundle(join(fixturesDir, 'gt-i18n-strings.ts'));
    expect(all).toContain('hashStringMessage');
    expect(all).not.toContain(PARSER_MARKER);
  });
});

describe('framework message API bundles', () => {
  it.each(['index', 'spa'])(
    'gt-vue %s excludes the ICU string parser',
    async (entry) => {
      const { all } = await bundle(join(packagesDir, `vue/dist/${entry}.mjs`));
      expect(all).toContain('gt-i18n.placeholder');
      expect(all).not.toContain(PARSER_MARKER);
    }
  );

  it.each([
    ['gt-react (react-server)', 'gt-react-rsc.ts', ['react-server']],
    ['gt-node', 'gt-node.ts', ['node']],
    ['gt-next (ssr)', 'gt-next.ts', ['node']],
    ['gt-next (react-server)', 'gt-next.ts', ['react-server']],
    ['gt-next/server', 'gt-next-server.ts', ['react-server']],
    ['gt-tanstack-start (server)', 'gt-tanstack-start.ts', ['node']],
  ])(
    '%s does not include the ICU string parser',
    async (_, fixture, conditions) => {
      const { all } = await bundle(join(fixturesDir, fixture), conditions);
      expect(all).toContain('gt-i18n.placeholder');
      expect(all).not.toContain(PARSER_MARKER);
    }
  );

  it.each([
    [
      '@generaltranslation/react-core/pure and /hooks',
      'react-core.ts',
      ['browser'],
    ],
    ['gt-react (client)', 'gt-react.ts', ['browser']],
    ['gt-next (client)', 'gt-next.ts', ['browser']],
    ['gt-react-native', 'gt-react-native.ts', ['react-native']],
    ['gt-tanstack-start (client)', 'gt-tanstack-start.ts', ['browser']],
  ])(
    '%s excludes the ICU parser, hot reload and runtime API from production message lookups',
    async (_, fixture, conditions) => {
      const { all } = await bundle(join(fixturesDir, fixture), conditions);
      expect(all).toContain('gt-i18n.placeholder');
      for (const marker of [
        PARSER_MARKER,
        API_CLIENT_MARKER,
        'subscribeToTranslationEvents',
      ]) {
        expect(all.includes(marker), marker).toBe(false);
      }
    }
  );
});
