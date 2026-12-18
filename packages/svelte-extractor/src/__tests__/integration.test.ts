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
<p>{t({ context: 'farewell' })\`Bye\`}</p>`;

describe('planSvelteExtraction', () => {
  it.each([
    [{}, false],
    [{ dependencies: { 'gt-svelte': '*' } }, true],
    [{ devDependencies: { 'gt-svelte': '*' } }, true],
    [{ peerDependencies: { 'gt-svelte': '*' } }, false],
    [
      {
        dependencies: { 'gt-svelte': '*' },
        optionalDependencies: { 'gt-svelte': '*' },
      },
      false,
    ],
  ])('checks direct ownership in %j', (manifest, handled) => {
    const projectRoot = createProject({
      'package.json': JSON.stringify(manifest),
    });
    expect(
      planSvelteExtraction({ library: 'gt-react', projectRoot }).handled
    ).toBe(handled);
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
              dataFormat: 'MESSAGE_TREE',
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
        dataFormat: 'MESSAGE_TREE',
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
        dataFormat: 'MESSAGE_TREE',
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

  it('locates dynamic metadata and skipped msg calls, and keeps valid tags', async () => {
    const projectRoot = createProject({
      'src/A.svelte': `<script>
  import { useGT, msg } from 'gt-svelte';
  const t = useGT();
</script>
<p>{t({ context: dynamic })\`Missing\`}</p>
{msg(dynamic)}
{t\`Literal {braces}\`}`,
    });
    const output = await extractFromSvelteProject(projectRoot);
    expect(output.errors).toEqual([
      expect.stringMatching(
        /^src\/A\.svelte \(5:5\): Could not extract the message\..*Details: .+/
      ),
    ]);
    expect(output.warnings).toEqual([
      expect.stringMatching(/^src\/A\.svelte \(6:2\): .*msg/),
    ]);
    expect(
      output.updates.map(({ source, dataFormat }) => ({ source, dataFormat }))
    ).toEqual([{ source: 'Literal {braces}', dataFormat: 'MESSAGE_TREE' }]);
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

  it('links derived variants at the same multiline template site', async () => {
    const target =
      "{msg({ context: 'welcome' })`Good ${\n  choose(morning ? 'morning' : 'evening')\n}`}";
    const file = 'src/Greeting.svelte';
    const projectRoot = createProject({
      [file]: `<script>import { msg, derive as choose } from 'gt-svelte';</script>\n${target}`,
    });
    const { updates, errors, warnings } = await extractFromSvelteProject(
      projectRoot,
      undefined,
      { includeSourceCodeContext: true }
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(updates.map(({ source }) => source)).toEqual([
      'Good morning',
      'Good evening',
    ]);
    for (const { metadata } of updates) {
      expect(metadata).toMatchObject({
        context: 'welcome',
        staticId: '7845fb8a14fa81b4',
        sourceCode: { [file]: [{ target }] },
      });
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
  // Match the ESTree shape of Svelte's script parser.
  const parse = (source: string) =>
    parseSync(source, {
      configFile: false,
      babelrc: false,
      sourceType: 'module',
      parserOpts: { plugins: ['estree', 'typescript'] },
    })!.program;
  const relativePath = 'src/lib/messages.ts';

  it('extracts native tags and literal msg calls in TypeScript scopes', () => {
    const output = extractFromSvelteModule(
      `import * as GT from 'gt-svelte';
import { msg as register, getGT as get } from 'gt-svelte';
export const save = register('Save');
export async function greet(name: string) {
  const t = await get();
  const translate = t;
  return translate({ context: 'greeting', maxChars: 20 })\`Hello, \${{ name }}!\`;
}
export const raw = GT.msg\`{braces}\`;
export function other(translate: Function) { return translate\`Ignored\`; }
`,
      { relativePath, parse }
    );
    expect(output.warnings).toEqual([]);
    expect(output.errors).toEqual([]);
    expect(output.updates).toEqual([
      {
        dataFormat: 'MESSAGE_TREE',
        source: 'Save',
        metadata: {
          hash: hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' }),
          filePaths: [relativePath],
        },
      },
      {
        dataFormat: 'MESSAGE_TREE',
        source: ['Hello, ', ['name'], '!'],
        metadata: {
          context: 'greeting',
          maxChars: 20,
          hash: hashSource({
            source: ['Hello, ', ['name'], '!'],
            context: 'greeting',
            maxChars: 20,
            dataFormat: 'MESSAGE_TREE',
          }),
          filePaths: [relativePath],
        },
      },
      {
        dataFormat: 'MESSAGE_TREE',
        source: '{braces}',
        metadata: {
          hash: hashSource({ source: '{braces}', dataFormat: 'MESSAGE_TREE' }),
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
