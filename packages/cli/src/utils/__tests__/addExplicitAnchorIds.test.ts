import { describe, it, expect, vi } from 'vitest';
import { addExplicitAnchorIds } from '../addExplicitAnchorIds.js';
import { logger } from '../../console/logger.js';
import type { HeadingIds } from '../../types/index.js';

function apply(
  source: string,
  translation: string,
  options: HeadingIds,
  type: 'md' | 'mdx' = 'mdx'
) {
  const run = (input: string) =>
    addExplicitAnchorIds(source, input, options, type, 'es/page.' + type);
  const output = run(translation);
  expect(run(output)).toBe(output);
  return output;
}

describe('Fumadocs heading IDs', () => {
  const generate = { format: 'fumadocs', mode: 'generate' } as const;
  const preserve = { format: 'fumadocs', mode: 'preserve' } as const;
  const translate = (source: string, target: string) =>
    apply(source, target, generate);

  it('preserves only bracket IDs and leaves literal braces alone', () => {
    const source = '## Install [#setup]\n\n## Install \\{#setup\\}';
    const target = '## Instalar [#otro]\n\n## Instalar \\{#setup\\}';
    const preserved = '## Instalar [#setup]\n\n## Instalar \\{#setup\\}';
    expect(apply(source, target, preserve)).toBe(preserved);
    expect(translate(source, target)).toBe(preserved + ' [#install-setup]');
    expect(apply('## API {#text}', '## API {#texto}', preserve, 'md')).toBe(
      '## API {#texto}'
    );
  });

  it('restores missing IDs without generating new ones', () => {
    expect(
      apply('## API [#public]\n\n## Other', '## API\n\n## Otro', preserve)
    ).toBe('## API [#public]\n\n## Otro');
  });

  it('uses the final line of multiline Setext headings and respects Markdown references', () => {
    const doc =
      'A long heading\nTitle\n---\n\n## [Guide][#setup]\n\n[#setup]: /setup\n\n<!-- footer -->';
    expect(apply(doc, doc, generate, 'md')).toBe(
      doc
        .replace('Title', 'Title [#a-long-headingtitle]')
        .replace('][#setup]', '][#setup] [#guide]')
    );
  });

  it('uses GitHub slugs and stable bracket IDs for translated headings', () => {
    const source =
      '## `--paginate`\n\n### `--paginate`\n\n## Words after `--`\n\n## 日本語';
    const translated =
      '## Paginar\n\n### Paginar\n\n## Palabras después de `--`\n\n## Japonés';
    const result = translate(source, translated);
    expect(result).toBe(
      '## Paginar [#--paginate]\n\n### Paginar [#--paginate-1]\n\n## Palabras después de `--` [#words-after---]\n\n## Japonés [#日本語]'
    );
  });

  it.each([
    ['## <Icon /> Install\n\n## Install', ['-install', 'install']],
    ['## Install {"SDK"}', ['install-sdk']],
    [
      '## Internal [!toc]\n\n## Internal\n\n## Only [toc]',
      ['internal', 'internal-1', 'only'],
    ],
    ['## API\n\n## Start [#API]', ['api', 'API']],
    ['## Internal [#custom] [!toc]', ['custom']],
    ['## Hidden \\[#intro] \\[!toc]\n\n## Intro', ['intro', 'intro-1']],
  ] as const)('matches Fumadocs source IDs for %s', (source, ids) => {
    const target = ids.map(() => '## Título').join('\n\n');
    const expected = ids.map((id) => '## Título [#' + id + ']').join('\n\n');
    expect(translate(source, target)).toBe(expected);
  });

  it('keeps a trailing TOC marker outside the ID on repeat processing', () => {
    const source = '## Hidden [#intro] [!toc]';
    const result = translate(source, '## Oculto [!toc]');
    expect(result).toBe('## Oculto [#intro] [!toc]');
  });

  it('escapes emphasis in a generated marker and reuses it on the next pass', () => {
    const source = '## `__init__`';
    const result = translate(source, '## Inicio');
    expect(result).toBe('## Inicio [#\\_\\_init\\_\\_]');
  });

  it('does not let an earlier issue reference consume the end of a heading', () => {
    const title = '## Ver [#123] para más información';
    expect(translate('## See issue', title)).toBe(title);
    const legacy = title + ' \\{#old\\}';
    expect(translate('## See issue', legacy)).toBe(legacy);
  });

  it('reserves explicit IDs and leaves JSX indentation and closing hashes intact', () => {
    const source = '## Setup [#install]\n\n<Tab>\n    ### Install ##\n</Tab>';
    const translated =
      '## Configurer [#install]\n\n<Tab>\n    ### Installer ##\n</Tab>';
    expect(translate(source, translated)).toBe(
      translated.replace('Installer ##', 'Installer [#install-1] ##')
    );
  });
});

describe('Mintlify heading IDs', () => {
  const generate = { format: 'mintlify', mode: 'generate' } as const;
  const preserve = { format: 'mintlify', mode: 'preserve' } as const;

  it('anchors real headings without changing links, code or formatting', () => {
    const headings = [
      ['# Getting Started', 'getting-started'],
      ['## **Bold Heading** with formatting', 'bold-heading-with-formatting'],
      ['## `Code Heading` example', 'code-heading-example'],
      ['## *Italic* and **mixed** formatting', 'italic-and-mixed-formatting'],
      ['### Code & Design Workflow!', 'code-design-workflow'],
      ['#### API Reference (v2.0)', 'api-reference-v20'],
      ['##### Getting Started: Step 1', 'getting-started-step-1'],
      ["###### What's New?", 'whats-new'],
    ];
    const rest = `
This section has no links pointing at it.

<Card href="#code-design-workflow">Link to workflow</Card>

[Link to step 1](#getting-started-step-1) and [Unclosed link(#test

<div>
  <a href="#whats-new">Raw JSX link</a>
</div>

\`\`\`markdown
## Fake Heading In Code Block
This is just an example
\`\`\`
`;
    const document = (anchor: (id: string) => string) =>
      headings.map(([heading, id]) => `${heading}${anchor(id)}\n`).join('\n') +
      rest;
    const input = document(() => '');
    expect(apply(input, input, generate)).toBe(
      document((id) => ' {#' + id + '}')
    );
  });

  it('restores only authored IDs in preserve mode', () => {
    const source = '## Setup {#intro}\n\n## Deploy\n\n## More {#more}';
    const target = '## Configurar {#otro}\n\n## Publicar\n\n## Más';
    expect(apply(source, target, preserve)).toBe(
      '## Configurar {#intro}\n\n## Publicar\n\n## Más {#more}'
    );
    expect(apply(source, target, generate)).toContain('## Publicar {#deploy}');
  });

  it('does not interpret brackets, escaped braces, code or link labels as IDs', () => {
    const doc =
      '## Fix [#123]\n\n## Example \\{#literal\\}\n\n## Use `{#code}`\n\n## Issue [#456](/issue)';
    expect(apply(doc, doc, preserve)).toBe(doc);
    expect(apply(doc, doc, generate)).toBe(
      '## Fix [#123] {#fix-123}\n\n## Example \\{#literal\\} {#example-literal}\n\n## Use `{#code}` {#use-code}\n\n## Issue [#456](/issue) {#issue-456}'
    );
  });

  it('reserves explicit IDs before numbering duplicates', () => {
    const doc =
      '## Setup\n\n## Setup\n\n## Deploy    {#setup}\n\n## Setup {#other}';
    expect(apply(doc, doc, generate)).toBe(
      '## Setup {#setup-2}\n\n## Setup {#setup-3}\n\n## Deploy {#setup}\n\n## Setup {#other}'
    );
  });

  it('keeps Markdown reference links intact and ignores underlined headings', () => {
    const doc =
      '## [Guide][#setup]\n\n[#setup]: /setup\n\nSetup\n=====\n\n<!-- comment -->';
    expect(apply(doc, doc, generate, 'md')).toBe(
      doc.replace('][#setup]', '][#setup] {#guide}')
    );
  });

  it.each([
    ['## Foo ##', '## Foo {#foo} ##'],
    [
      '## <Badge>Early Access</Badge> API',
      '## <Badge>Early Access</Badge> API {#early-access-api}',
    ],
    ['## country\\_code', '## country\\_code {#country_code}'],
    ['## l&#39;application', '## l&#39;application {#lapplication}'],
    ['## 日本語', '## 日本語 {#section}'],
    [
      '<div id="card">\n  ## Foo\n\n  Body.\n</div>',
      '<div id="card">\n  ## Foo {#foo}\n\n  Body.\n</div>',
    ],
    ['Setup\n=====\n', 'Setup\n=====\n'],
  ])('keeps heading syntax intact: %s', (input, expected) => {
    expect(apply(input, input, generate)).toBe(expected);
  });

  it('matches nested JSX headings and moves only deeply indented IDs to the margin', () => {
    const source =
      '## Alpha {#alpha}\n\n<Tabs>\n  <Tab>\n## Nested {#nested}\n  </Tab>\n</Tabs>\n\n## Beta';
    const target =
      '## Uno\n\n<Tabs>\n  <Tab>\n    ## Dos\n  </Tab>\n</Tabs>\n\n   ## Tres';
    expect(apply(source, target, generate)).toBe(
      '## Uno {#alpha}\n\n<Tabs>\n  <Tab>\n## Dos {#nested}\n  </Tab>\n</Tabs>\n\n   ## Tres {#beta}'
    );
  });

  it.each(['## Uno', '## Uno\n\n### Dos'])(
    'skips the entire file for misaligned headings: %s',
    (target) => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      try {
        expect(apply('## One\n\n## Two', target, generate)).toBe(target);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('es/page.mdx')
        );
      } finally {
        warn.mockRestore();
      }
    }
  );
});
