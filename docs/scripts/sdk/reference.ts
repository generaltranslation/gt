import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PhrasingContent, TableRow } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { mdxToMarkdown } from 'mdast-util-mdx';
import { toMarkdown } from 'mdast-util-to-markdown';
import { extractHeadings } from '../validate-links.ts';
import type { createSdkExtractor } from './extract.ts';
import type { SdkPage } from './pages.ts';

// The generated SDK includes operations that are deliberately absent from the public spec.
const contract: {
  paths: Record<
    string,
    Record<string, { operationId: string; 'x-internal'?: boolean }>
  >;
} = JSON.parse(
  readFileSync(
    new URL('../../../packages/api/spec/openapi.json', import.meta.url),
    'utf8'
  )
);
const internalOperations = Object.values(contract.paths).flatMap((path) =>
  Object.values(path)
    .filter((op) => op['x-internal'])
    .map((op) => op.operationId.toLowerCase())
);

const markdown = {
  extensions: [gfmTableToMarkdown({ tablePipeAlign: false }), mdxToMarkdown()],
};

function row(...cells: PhrasingContent[][]): TableRow {
  return {
    type: 'tableRow',
    children: cells.map((children) => ({ type: 'tableCell', children })),
  };
}

function description(text: string): PhrasingContent[] {
  const [paragraph, extra] = fromMarkdown(text).children;
  if (
    !extra &&
    paragraph?.type === 'paragraph' &&
    paragraph.children.every(
      (node) =>
        node.type === 'text' ||
        node.type === 'inlineCode' ||
        (node.type === 'link' &&
          node.url.startsWith('https://') &&
          node.children.every((child) => child.type === 'text'))
    )
  )
    return paragraph.children;
  return [{ type: 'text', value: text }];
}

function renderBlock(
  { kind, from, symbol }: SdkPage['blocks'][number],
  extract: ReturnType<typeof createSdkExtractor>,
  headings: Set<string>
) {
  const key = `${from}#${symbol}`;
  const facts = extract(from, symbol);
  const lines: string[] = [];
  if (kind !== 'returns') {
    const props = kind === 'properties';
    const fields = props
      ? facts.properties()
      : facts.kind === 'function'
        ? facts.parameters()
        : undefined;
    assert(fields, key + ' is not a function.');
    assert(fields.size, 'No public fields for ' + key + '.');
    const rows = [
      row(
        [{ type: 'text', value: props ? 'Property' : 'Parameter' }],
        [{ type: 'text', value: 'Type' }],
        [{ type: 'text', value: 'Description' }]
      ),
    ];
    for (const [name, field] of fields) {
      assert(/^[\w$]+$/.test(name), 'Invalid SDK field: ' + name);
      assert(
        field.description,
        `Missing description for ${name}. Add TSDoc to ${symbol}.`
      );
      const id = name.toLowerCase();
      const label = {
        type: 'inlineCode',
        value: name + (field.optional ? '?' : ''),
      } as const;
      const details = description(field.description);
      if (field.default)
        details.push(
          { type: 'text', value: ' Default: ' },
          { type: 'inlineCode', value: field.default }
        );
      rows.push(
        row(
          [
            headings.has(id)
              ? { type: 'link', url: '#' + id, children: [label] }
              : label,
          ],
          [{ type: 'inlineCode', value: field.type }],
          details
        )
      );
    }
    lines.push(
      toMarkdown({ type: 'table', children: rows }, markdown).trimEnd()
    );
  }
  if (kind === 'returns' || kind === 'call') {
    assert(facts.kind === 'function', key + ' has no return type.');
    if (lines.length) lines.push('');
    const types = facts
      .returns()
      .map((value) =>
        toMarkdown({ type: 'inlineCode', value }, markdown).trimEnd()
      );
    lines.push('**Returns:** ' + types.join(' or '));
  }
  const output = lines.join('\n');
  const serialized = (key + output).toLowerCase();
  assert(
    !serialized.includes('usertokenprovider') &&
      !internalOperations.some((operation) => serialized.includes(operation)),
    'Do not publish internal authentication or operations.'
  );
  return output;
}

export function renderSdkPage(
  { blocks, path, content, tree }: SdkPage,
  extract: ReturnType<typeof createSdkExtractor>
) {
  assert(
    !/userTokenProvider/i.test(content),
    path + ': Do not publish internal authentication.'
  );
  const headings = extractHeadings(tree);
  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  let output = '';
  let cursor = 0;
  for (const block of blocks) {
    try {
      const markdown = renderBlock(block, extract, headings);
      output +=
        content.slice(cursor, block.start) +
        newline.repeat(2) +
        markdown.replaceAll('\n', newline) +
        newline.repeat(2);
      cursor = block.end;
    } catch (error) {
      throw new Error(
        `${path}:${block.line}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return output + content.slice(cursor);
}
