import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSync } from '@babel/core';
import { hashSource } from 'generaltranslation/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractFromSvelteModule,
  extractFromSvelteProject,
  planSvelteExtraction,
} from '../integration.js';

let root: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function createProject(files: Record<string, string>): string {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-svelte-extract-'));
  for (const [file, content] of Object.entries(files)) {
    const filePath = path.join(root, file);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  return root;
}

const GREETING = `<script>
  import { T, Var, useGT } from 'gt-svelte';
  const t = useGT();
  let { name } = $props();
</script>
<T context="greeting">Hello <Var>{name}</Var></T>
<p>{t('Bye', { $context: 'farewell' })}</p>`;

describe('planSvelteExtraction', () => {
  it('ignores projects that do not select gt-svelte', () => {
    expect(
      planSvelteExtraction({ library: 'gt-react', projectRoot: '.' }).handled
    ).toBe(false);
  });

  it.each([
    ['{src,../../packages}/**'],
    ['../../packages/**', '!**/node_modules/**'],
    ['././../../packages/././**', '!././**/node_modules/**'],
    ['{src,./../../packages}/**/*.svelte', '!**/node_modules/**'],
    ['**/*.svelte', '././../../packages/**/*.svelte', '!**/node_modules/**'],
  ])('prunes linked dependencies for %s', async (...patterns) => {
    const component = (label: string) =>
      `<script>import { T } from 'gt-svelte';</script><T>${label}</T>`;
    const workspace = createProject({
      'projects/web/package.json': '{}',
      'packages/ui/Page.svelte': component('Page'),
      'packages/ui/test/Example.svelte': component('Example'),
      'packages/ui/node_modules/lib/Listed.svelte': component('Listed'),
      'linked/Other.svelte': component('Other'),
    });
    for (const dir of ['node_modules', '.cache/node_modules']) {
      const dependencies = path.join(workspace, 'packages/ui', dir);
      fs.mkdirSync(dependencies, { recursive: true });
      fs.symlinkSync(
        path.join(workspace, 'linked'),
        path.join(dependencies, 'linked'),
        'junction'
      );
    }
    const app = path.join(workspace, 'projects/web');
    const reads = vi.spyOn(fs.promises, 'readdir');
    const output = await extractFromSvelteProject(app, [
      ...patterns,
      '!././**/test/**',
    ]);
    const directories = reads.mock.calls.map(([dir]) =>
      path.relative(workspace, String(dir))
    );
    expect(directories).toContain(path.join('packages', 'ui'));
    expect(
      directories.filter((dir) => dir.split(path.sep).includes('node_modules'))
    ).toEqual([]);
    expect(output.updates.map(({ source }) => source)).toEqual(['Page']);
    const listed = '../../packages/ui/node_modules/lib/Listed.svelte';
    expect(
      (await extractFromSvelteProject(app, [listed])).updates.map(
        ({ source }) => source
      )
    ).toEqual(['Listed']);
    expect(
      (await extractFromSvelteProject(app, [listed, '!**/Listed.svelte']))
        .updates
    ).toEqual([]);
  });

  it('bounds aliases and cycles without hiding the original component', async () => {
    const workspace = createProject({
      'app/src/ui/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
      'external/Link.svelte': `<script>import { T } from 'gt-svelte';</script><T>Link</T>`,
    });
    const app = path.join(workspace, 'app');
    const src = path.join(app, 'src');
    const external = path.join(workspace, 'external');
    fs.symlinkSync(path.join(src, 'ui'), path.join(src, 'alias'), 'junction');
    for (const name of ['left', 'right']) {
      fs.symlinkSync(external, path.join(src, name), 'junction');
    }
    fs.symlinkSync(external, path.join(external, 'back'), 'junction');
    const reads = vi.spyOn(fs.promises, 'readdir');
    const { updates } = await extractFromSvelteProject(app, [
      'src/**/*.svelte',
    ]);
    expect(new Set(updates.map(({ source }) => source))).toEqual(
      new Set(['Link', 'Page'])
    );
    expect(
      updates.find(({ source }) => source === 'Page')?.metadata.filePaths
    ).toEqual([path.join('src', 'ui', 'Page.svelte')]);
    expect(reads).toHaveBeenCalledTimes(3);
  });

  it('keeps components selected only through a directory alias', async () => {
    const workspace = createProject({
      'app/src/.generated/ui/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
      'external/Link.svelte': `<script>import { T } from 'gt-svelte';</script><T>Link</T>`,
    });
    const app = path.join(workspace, 'app');
    const src = path.join(app, 'src');
    fs.symlinkSync(
      path.join(src, '.generated/ui'),
      path.join(src, 'components'),
      'junction'
    );
    for (const name of ['a', 'pages']) {
      fs.symlinkSync(
        path.join(workspace, 'external'),
        path.join(src, name),
        'junction'
      );
    }
    const output = await extractFromSvelteProject(app, [
      'src/**/@(components|pages)/*.svelte',
    ]);
    expect(output.updates.map(({ metadata }) => metadata.filePaths)).toEqual([
      [path.join('src', 'components', 'Page.svelte')],
      [path.join('src', 'pages', 'Link.svelte')],
    ]);
  });

  it.each([
    [
      ['src/**/*.svelte', '!src/!(components)/**/*'],
      ['App', 'Page'],
    ],
    [
      ['src/**/*.svelte', '!src/**/!(components)/**/*'],
      ['App', 'Page'],
    ],
    [['src/@(components|.generated)/**/*.svelte'], ['Page', 'Panel']],
    [['src/[.]generated/**/*.svelte'], ['Panel']],
  ])('respects directory alternatives in %j', async (patterns, expected) => {
    const component = (text: string) =>
      `<script>import { T } from 'gt-svelte';</script><T>${text}</T>`;
    const app = createProject({
      'src/App.svelte': component('App'),
      'src/components/Page.svelte': component('Page'),
      'src/.generated/Panel.svelte': component('Panel'),
      'src/test/Other.svelte': component('Other'),
    });
    const { updates } = await extractFromSvelteProject(app, patterns);
    expect(new Set(updates.map(({ source }) => source))).toEqual(
      new Set(expected)
    );
  });

  it('prefers a real component path across linked roots and explicitly named files', async () => {
    const app = createProject({
      'real/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    fs.symlinkSync(path.join(app, 'real'), path.join(app, 'alias'), 'junction');
    const { updates } = await extractFromSvelteProject(app, [
      'real/**',
      'alias/**',
      'alias/Page.svelte',
    ]);
    expect(updates.map(({ metadata }) => metadata.filePaths)).toEqual([
      [path.join('real', 'Page.svelte')],
    ]);
  });

  it('keeps same-named components under different physical roots', async () => {
    const workspace = createProject({
      'app/components/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Local</T>`,
      'shared/components/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Shared</T>`,
    });
    fs.mkdirSync(path.join(workspace, 'shared/src'));
    fs.symlinkSync(
      path.join(workspace, 'shared/components'),
      path.join(workspace, 'shared/src/ui'),
      'junction'
    );
    fs.symlinkSync(
      path.join(workspace, 'shared/src'),
      path.join(workspace, 'app/src'),
      'junction'
    );
    const { updates } = await extractFromSvelteProject(
      path.join(workspace, 'app')
    );
    expect(updates.map(({ source }) => source)).toEqual(['Local', 'Shared']);
  });

  it.each(['directory', 'file'])(
    'keeps a nested %s link when only the second path matches',
    async (kind) => {
      if (kind === 'file' && process.platform === 'win32') return;
      const workspace = createProject({
        'packages/team/ui/src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
        'external/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
      });
      const dir = path.join(workspace, 'packages/team/ui/src');
      fs.symlinkSync(dir, path.join(workspace, 'packages/alias'), 'junction');
      if (kind === 'file')
        fs.symlinkSync(
          path.join(workspace, 'external/Page.svelte'),
          path.join(dir, 'Page.svelte'),
          'file'
        );
      else
        fs.symlinkSync(
          path.join(workspace, 'external'),
          path.join(dir, 'components'),
          'junction'
        );
      const { updates } = await extractFromSvelteProject(workspace, [
        'packages/**/src/**/*.svelte',
      ]);
      expect(updates.map(({ source }) => source)).toEqual(['Home', 'Page']);
    }
  );

  it('keeps linked components when a second glob visits an alias first', async () => {
    const app = createProject({
      'pkg-ui/src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
      'external/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    const dir = path.join(app, 'pkg-ui/src');
    fs.symlinkSync(
      path.join(app, 'external'),
      path.join(dir, 'components'),
      'junction'
    );
    fs.symlinkSync(dir, path.join(app, 'alias'), 'junction');
    const { updates } = await extractFromSvelteProject(app, [
      'pkg-*/src/**/*.svelte',
      '**/*.js',
    ]);
    expect(updates.map(({ source }) => source)).toEqual(['Home', 'Page']);
  });

  it('skips an excluded alias before reading its nested links', async () => {
    const app = createProject({
      'src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
      'src/team/ui/Child.svelte': `<script>import { T } from 'gt-svelte';</script><T>Child</T>`,
      'external/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    const dir = path.join(app, 'src/team/ui');
    const ignored = path.join(app, 'src/ignored');
    fs.symlinkSync(
      path.join(app, 'external'),
      path.join(dir, 'components'),
      'junction'
    );
    fs.symlinkSync(dir, ignored, 'junction');
    const reads = vi.spyOn(fs.promises, 'readdir');
    const { updates } = await extractFromSvelteProject(app, [
      'src/**/*.svelte',
      '!src/ignored/**/*',
    ]);
    expect(reads.mock.calls.map(([file]) => file)).not.toContain(ignored);
    expect(new Set(updates.map(({ source }) => source))).toEqual(
      new Set(['Home', 'Child', 'Page'])
    );
  });

  it.each(['**', '**/*'])(
    'keeps linked descendants of a matching src/%s',
    async (suffix) => {
      const workspace = createProject({
        'projects/web/package.json': '{}',
        'packages/ui/src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
        'packages/shared/cards/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
      });
      fs.symlinkSync(
        path.join(workspace, 'packages/shared'),
        path.join(workspace, 'packages/ui/src/components'),
        'junction'
      );
      const { updates } = await extractFromSvelteProject(
        path.join(workspace, 'projects/web'),
        [`../../packages/**/src/${suffix}`]
      );
      expect(updates.map(({ source }) => source)).toEqual(['Home', 'Page']);
    }
  );

  it.each(['../*/src/**/*.svelte', '../../packages/*/src/**/*.svelte'])(
    'keeps the logical workspace prefix in %s',
    async (pattern) => {
      const workspace = createProject({
        'packages/web/src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
        'packages/shared/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
      });
      const link = path.join(workspace, 'packages/ui/src');
      fs.mkdirSync(path.dirname(link));
      fs.symlinkSync(path.join(workspace, 'packages/shared'), link, 'junction');
      const { updates } = await extractFromSvelteProject(
        path.join(workspace, 'packages/web'),
        [pattern]
      );
      expect(updates.map(({ source }) => source)).toEqual(['Page', 'Home']);
    }
  );

  it('distinguishes aliases in an extglob spanning directories', async () => {
    const workspace = createProject({
      'shared/landing/Welcome.svelte': `<script>import { T } from 'gt-svelte';</script><T>Welcome</T>`,
      'shared/settings/Profile.svelte': `<script>import { T } from 'gt-svelte';</script><T>Profile</T>`,
    });
    fs.mkdirSync(path.join(workspace, 'src'));
    for (const name of ['admin', 'web']) {
      fs.symlinkSync(
        path.join(workspace, 'shared'),
        path.join(workspace, 'src', name),
        'junction'
      );
    }
    const { updates } = await extractFromSvelteProject(workspace, [
      'src/**/@(web/landing|admin/settings)/**/*.svelte',
    ]);
    expect(updates.map(({ source }) => source)).toEqual(['Profile', 'Welcome']);
  });

  it('applies recursive exclusions to explicit parent files mixed with local files', async () => {
    const workspace = createProject({
      'projects/web/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
      'projects/admin/test/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    const { updates } = await extractFromSvelteProject(
      path.join(workspace, 'projects/web'),
      ['Home.svelte', '././../admin/test/Page.svelte', '!**/test/**']
    );
    expect(updates.map(({ source }) => source)).toEqual(['Home']);
  });

  it('does not discard a cycle-free path to a component after a cyclic visit', async () => {
    const workspace = createProject({
      'packages/ui/src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
      'packages/app/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    fs.mkdirSync(path.join(workspace, 'shared'));
    fs.symlinkSync(
      path.join(workspace, 'packages/app'),
      path.join(workspace, 'shared/components'),
      'junction'
    );
    for (const dir of ['packages/app/src', 'packages/ui/src/lib']) {
      fs.mkdirSync(path.join(workspace, dir), { recursive: true });
      fs.symlinkSync(
        path.join(workspace, 'shared'),
        path.join(workspace, dir, 'shared'),
        'junction'
      );
    }
    const { updates } = await extractFromSvelteProject(workspace, [
      'packages/**/src/**/*.svelte',
    ]);
    expect(updates.map(({ source }) => source)).toEqual(['Home', 'Page']);
  });

  it('distinguishes literal Svelte files from brace-expanded globs', async () => {
    const workspace = createProject({
      'src/Home.svelte': `<script>import { T } from 'gt-svelte';</script><T>Home</T>`,
      'node_modules/lib/Page.svelte': `<script>import { T } from 'gt-svelte';</script><T>Page</T>`,
    });
    const { updates } = await extractFromSvelteProject(workspace, [
      '{src/Home,node_modules/lib/Page}.svelte',
    ]);
    expect(updates.map(({ source }) => source)).toEqual(['Home']);
  });

  it('extracts .svelte files and merges them with the primary extractor', async () => {
    const projectRoot = createProject({
      'src/routes/+page.svelte': GREETING,
      'src/lib/Other.svelte': GREETING,
      'src/lib/Broken.svelte': `<script>import { T } from 'gt-svelte'; let x;</script><T>{x}</T>`,
      'node_modules/pkg/Ignored.svelte': GREETING,
    });
    const plan = planSvelteExtraction({ library: 'gt-svelte', projectRoot });
    expect(plan.handled).toBe(true);
    if (!plan.handled) return;

    const primaryPatterns: (string[] | undefined)[] = [];
    const output = await plan.run({
      extractPrimary: async (patterns) => {
        primaryPatterns.push(patterns);
        return {
          updates: [
            {
              dataFormat: 'ICU',
              source: 'From TypeScript',
              metadata: { hash: 'primary', filePaths: ['src/lib/a.ts'] },
            },
          ],
          errors: [],
          warnings: ['primary warning'],
        };
      },
    });

    expect(primaryPatterns).toEqual([undefined]);
    expect(output.warnings).toEqual(['primary warning']);
    expect(output.errors).toEqual([
      'src/lib/Broken.svelte (1:58): Dynamic content inside <T> must be wrapped in a variable component. Wrap it in <Var>, <Num>, <Currency>, <DateTime>, or <RelativeTime>.',
    ]);
    expect(
      output.updates.map(({ dataFormat, source, metadata }) => ({
        dataFormat,
        source,
        context: metadata.context,
        filePaths: metadata.filePaths,
      }))
    ).toEqual([
      {
        dataFormat: 'ICU',
        source: 'From TypeScript',
        context: undefined,
        filePaths: ['src/lib/a.ts'],
      },
      {
        dataFormat: 'JSX',
        source: ['Hello ', { i: 1, v: 'v' }],
        context: 'greeting',
        filePaths: ['src/lib/Other.svelte', 'src/routes/+page.svelte'],
      },
      {
        dataFormat: 'ICU',
        source: 'Bye',
        context: 'farewell',
        filePaths: ['src/lib/Other.svelte', 'src/routes/+page.svelte'],
      },
    ]);
  });

  it('keeps .svelte files out of explicit primary patterns', async () => {
    const projectRoot = createProject({ 'app/Page.svelte': GREETING });
    const plan = planSvelteExtraction({
      library: 'gt-svelte',
      projectRoot,
      filePatterns: ['app/**/*'],
    });
    if (!plan.handled) throw new Error('expected a plan');
    const primaryPatterns: (string[] | undefined)[] = [];
    const output = await plan.run({
      extractPrimary: async (patterns) => {
        primaryPatterns.push(patterns);
        return { updates: [], errors: [], warnings: [] };
      },
    });
    expect(primaryPatterns).toEqual([['app/**/*', '!**/*.svelte']]);
    expect(output.updates).toHaveLength(2);
  });

  it.each([
    ['a line comment', '// Sass comment\n  .accent { color: red; }'],
    ['a top-level variable', '$accent: red;\n  .accent { color: $accent; }'],
    ['interpolation', '.accent { #{$prop}: 1px; }'],
  ])(
    'extracts components whose <style lang="scss"> has %s',
    async (_label, scss) => {
      const projectRoot = createProject({
        'src/routes/+page.svelte': `<script>
  import { T } from 'gt-svelte';
</script>

<p><T>Styled <b class="accent">text</b></T></p>

<style lang="scss">
  ${scss}
</style>
`,
      });
      const plan = planSvelteExtraction({ library: 'gt-svelte', projectRoot });
      if (!plan.handled) throw new Error('expected a plan');
      const output = await plan.run();
      expect(output.errors).toEqual([]);
      expect(output.updates.map((update) => update.source)).toEqual([
        ['Styled ', { t: 'b', i: 1, c: 'text' }],
      ]);
    }
  );

  it('reports invalid ICU messages as warnings and leaves them out', async () => {
    const projectRoot = createProject({
      'src/A.svelte': `<script>
  import { useGT } from 'gt-svelte';
  const t = useGT();
</script>
<p>{t('Hello {name', { name: 'x' })}</p>`,
    });
    const plan = planSvelteExtraction({ library: 'gt-svelte', projectRoot });
    if (!plan.handled) throw new Error('expected a plan');
    const output = await plan.run();
    expect(output.errors).toEqual([]);
    expect(output.warnings).toEqual([
      expect.stringMatching(
        /^src\/A\.svelte \(5:7\): Found invalid ICU string "Hello \{name"/
      ),
    ]);
    expect(output.updates).toEqual([]);
  });

  it('reports the $format of each string as its data format', async () => {
    const projectRoot = createProject({
      'src/A.svelte': `<script>
  import { useGT } from 'gt-svelte';
  const t = useGT();
</script>
<p>{t('Literal {braces}', { $format: 'STRING' })}</p>
<p>{t('Hello')}</p>`,
    });
    const plan = planSvelteExtraction({ library: 'gt-svelte', projectRoot });
    if (!plan.handled) throw new Error('expected a plan');
    const output = await plan.run();
    expect(output.errors).toEqual([]);
    expect(
      output.updates.map(({ source, dataFormat }) => ({ source, dataFormat }))
    ).toEqual([
      { source: 'Literal {braces}', dataFormat: 'STRING' },
      { source: 'Hello', dataFormat: 'ICU' },
    ]);
  });

  it('includes source code context when asked', async () => {
    const page = `<script>
  import { T } from 'gt-svelte';
</script>
<T>Hello</T>
`;
    const projectRoot = createProject({
      'src/A.svelte': page,
      'src/B.svelte': page,
    });
    for (const includeSourceCodeContext of [false, true]) {
      const plan = planSvelteExtraction({
        library: 'gt-svelte',
        projectRoot,
        includeSourceCodeContext,
      });
      if (!plan.handled) throw new Error('expected a plan');
      const [update] = (await plan.run()).updates;
      const entry = {
        before: "<script>\n  import { T } from 'gt-svelte';\n</script>",
        target: '<T>Hello</T>',
        after: '',
      };
      expect(update.metadata.sourceCode).toEqual(
        includeSourceCodeContext
          ? { 'src/A.svelte': [entry], 'src/B.svelte': [entry] }
          : undefined
      );
    }
  });

  it('extracts files in dist directories and explicitly listed files', async () => {
    const page = (text: string) => `<script>
  import { T } from 'gt-svelte';
</script>
<T>${text}</T>`;
    const projectRoot = createProject({
      'src/routes/dist/+page.svelte': page('Distributors'),
      'src/node_modules/pkg/Dependency.svelte': page('Dependency'),
      'node_modules/pkg/Listed.svelte': page('Listed'),
    });
    const sourcesFor = async (filePatterns?: string[]) =>
      (await extractFromSvelteProject(projectRoot, filePatterns)).updates.map(
        (update) => update.source
      );

    expect(await sourcesFor()).toEqual(['Distributors']);
    expect(await sourcesFor(['src/routes/dist/+page.svelte'])).toEqual([
      'Distributors',
    ]);
    expect(
      await sourcesFor(['**/*.svelte', 'node_modules/pkg/Listed.svelte'])
    ).toEqual(['Listed', 'Distributors']);
    expect(
      await sourcesFor(['node_modules/pkg/Listed.svelte', '!**/Listed.svelte'])
    ).toEqual([]);
  });
});

describe('extractFromSvelteModule', () => {
  // The ESTree output the host CLI passes for JavaScript and TypeScript.
  const parse = (source: string) =>
    parseSync(source, {
      configFile: false,
      babelrc: false,
      sourceType: 'module',
      parserOpts: { plugins: ['estree', 'typescript'] },
    })!.program;
  const relativePath = 'src/lib/messages.ts';

  it('extracts the string calls a component script supports', () => {
    const output = extractFromSvelteModule(
      `import * as GT from 'gt-svelte';
import { msg as register, type GTFunctionType } from 'gt-svelte';
export const labels = register(['Save', 'Close' as string], { $id: 'labels' });
export function greet(name: string): string {
  const t: GTFunctionType = GT.useGT();
  return t('Hello, ' + '{name}!', { name, $context: 'greeting', $maxChars: 20 });
}
export const raw = register('{braces}', { $format: 'STRING' });
`,
      { relativePath, parse }
    );

    expect(output.warnings).toEqual([]);
    expect(output.errors).toEqual([
      'src/lib/messages.ts (3:41): Translated strings must be string literals. Pass a string literal and supply dynamic values as ICU variables in the options.',
    ]);
    expect(output.updates).toEqual([
      {
        dataFormat: 'ICU',
        source: 'Save',
        metadata: {
          id: 'labels.0',
          hash: hashSource({ source: 'Save', dataFormat: 'ICU' }),
          filePaths: [relativePath],
        },
      },
      {
        dataFormat: 'ICU',
        source: 'Hello, {name}!',
        metadata: {
          context: 'greeting',
          maxChars: 20,
          hash: hashSource({
            source: 'Hello, {name}!',
            context: 'greeting',
            maxChars: 20,
            dataFormat: 'ICU',
          }),
          filePaths: [relativePath],
        },
      },
      {
        dataFormat: 'STRING',
        source: '{braces}',
        metadata: {
          hash: hashSource({ source: '{braces}', dataFormat: 'STRING' }),
          filePaths: [relativePath],
        },
      },
    ]);
  });

  it('includes source code context when asked', () => {
    const source = `import { msg } from 'gt-svelte';

export const save = msg('Save');
`;
    const [update] = extractFromSvelteModule(source, {
      relativePath,
      parse,
      includeSourceCodeContext: true,
    }).updates;
    expect(update.metadata.sourceCode).toEqual({
      [relativePath]: [
        {
          before: "import { msg } from 'gt-svelte';\n",
          target: "export const save = msg('Save');",
          after: '',
        },
      ],
    });
  });

  it('skips modules that do not import gt-svelte', () => {
    const parseModule = vi.fn(parse);
    const empty = { updates: [], errors: [], warnings: [] };
    expect(
      extractFromSvelteModule(`export const save = msg('Save');`, {
        relativePath,
        parse: parseModule,
      })
    ).toEqual(empty);
    expect(parseModule).not.toHaveBeenCalled();
    expect(
      extractFromSvelteModule(
        `import { msg } from 'gt-react'; // not gt-svelte\nmsg('Save');`,
        { relativePath, parse }
      )
    ).toEqual(empty);
  });
});
