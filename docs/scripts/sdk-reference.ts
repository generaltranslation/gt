import assert from 'node:assert/strict';
import type { Heading } from 'mdast';
import { visit } from 'unist-util-visit';
import * as v from 'valibot';
import type { Field, createSdkExtractor } from './sdk-facts.ts';
import type { SdkPage } from './sdk-pages.ts';
import { headingAnchors } from './validate-links.ts';

const name = v.pipe(v.string(), v.nonEmpty('Expected a non-empty string.'));
const reference = v.strictObject({ from: name, symbol: name });
const param = v.strictObject({
  name: v.pipe(name, v.regex(/^[\w$]+$/)),
  href: v.optional(v.pipe(name, v.regex(/^#[\w-]+$/))),
  default: v.optional(v.pipe(name, v.regex(/^[^`\r\n]+$/))),
});

type Block = SdkPage['blocks'][number];
type Fields = Record<string, Field>;
type SymbolFacts = {
  parameters?: Fields;
  properties?: Fields;
  returns?: string[];
};

function attributes(block: Block) {
  const values = new Map<string, string>();
  for (const attr of block.attributes) {
    assert(
      attr.type === 'mdxJsxAttribute' && typeof attr.value === 'string',
      `<${block.name}> requires literal string attributes.`
    );
    assert(
      !values.has(attr.name),
      `Duplicate ${attr.name} on <${block.name}>.`
    );
    values.set(attr.name, attr.value);
  }
  return Object.fromEntries(values);
}

function validateRows(
  block: Block,
  fields: Fields,
  anchors: Map<string, Heading>,
  used: Set<Heading>,
  path: string
) {
  assert(
    block.type === 'mdxJsxFlowElement',
    `Put <${block.name}> on its own line.`
  );
  const names = new Set<string>();
  const missing = new Set(
    Object.keys(fields).filter((field) => !fields[field]?.description)
  );
  for (const child of block.children) {
    for (const row of child.type === 'paragraph' ? child.children : [child]) {
      if (row.type === 'text' && !row.value.trim()) continue;
      assert(
        (row.type === 'mdxJsxTextElement' ||
          row.type === 'mdxJsxFlowElement') &&
          row.name === 'Param',
        `Expected <Param> inside <${block.name}>.`
      );
      const attrs = attributes(row);
      const parsed = v.safeParse(param, attrs);
      if (!parsed.success) {
        const issue = parsed.issues[0];
        const key = issue.path?.[0]?.key;
        assert(typeof key === 'string', issue.message);
        const attr = row.attributes.find(
          (a) => a.type === 'mdxJsxAttribute' && a.name === key
        );
        throw new Error(
          `${path}:${attr?.position?.start.line ?? row.position?.start.line}: ${attrs.name || 'Param'}.${key}: ${issue.message}`
        );
      }
      const { name, href } = parsed.output;
      assert(!names.has(name), `Duplicate SDK field: ${name}`);
      assert(Object.hasOwn(fields, name), `Unknown SDK field: ${name}`);
      names.add(name);
      visit(row, (node) => {
        if (
          node !== row &&
          (node.type === 'mdxJsxFlowElement' ||
            node.type === 'mdxJsxTextElement')
        ) {
          throw new Error(
            `${path}:${node.position?.start.line}: Nested <${node.name}> inside ${name}.`
          );
        }
      });
      const description =
        row.children.length === 1 && row.children[0]?.type === 'paragraph'
          ? row.children[0].children
          : row.children;
      assert(
        description.every((node) =>
          ['text', 'inlineCode', 'link', 'emphasis', 'strong'].includes(
            node.type
          )
        ),
        `Write a single paragraph for ${name}.`
      );
      if (description.some((node) => node.type !== 'text' || node.value.trim()))
        missing.delete(name);
      if (href) {
        const heading = anchors.get(href.slice(1));
        assert(heading, `Missing detail heading ${href}.`);
        assert(
          !used.has(heading),
          `Two SDK fields target ${href}. Use distinct anchors.`
        );
        used.add(heading);
      }
    }
  }
  assert(
    !missing.size,
    `Missing SDK descriptions for ${[...missing].join(', ')}. Add TSDoc or a Param override.`
  );
}

export function collectSdkFacts(
  pages: Iterable<SdkPage>,
  extract: ReturnType<typeof createSdkExtractor>
) {
  const symbols = new Map<string, SymbolFacts>();
  for (const { blocks, tree, path, content } of pages) {
    const anchors = headingAnchors(tree);
    const used = new Set<Heading>();
    assert(
      !/userTokenProvider/i.test(content),
      `${path}: Do not publish internal authentication.`
    );
    for (const block of blocks) {
      try {
        assert(
          block.name === 'SDKParameters' ||
            block.name === 'SDKProperties' ||
            block.name === 'SDKReturns',
          `Unexpected <${block.name}>.`
        );
        const source = v.parse(reference, attributes(block));
        const key = `${source.from}#${source.symbol}`;
        const facts = extract(source.from, source.symbol);
        const selected = symbols.get(key) ?? {};
        if (block.name === 'SDKReturns') {
          assert(!block.children.length, 'SDKReturns must be empty.');
          assert(facts.kind === 'function', `${key} has no return type.`);
          selected.returns = facts.returns();
        } else if (block.name === 'SDKParameters') {
          assert(facts.kind === 'function', `${key} is not a function.`);
          selected.parameters = Object.fromEntries(facts.parameters());
          validateRows(block, selected.parameters, anchors, used, path);
        } else {
          assert(facts.kind === 'object', `${key} is not an object type.`);
          selected.properties = Object.fromEntries(facts.properties());
          validateRows(block, selected.properties, anchors, used, path);
        }
        const fields = selected.parameters ?? selected.properties ?? {};
        const codes = [
          ...Object.values(fields).flatMap((field) =>
            field.default ? [field.type, field.default] : [field.type]
          ),
          ...(selected.returns ?? []),
        ];
        assert(
          codes.every((type) => !/[\r\n`]/.test(type)),
          `Cannot safely render a multiline or backtick value for ${key}.`
        );
        symbols.set(key, selected);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith(path + ':'))
          throw error;
        throw new Error(
          `${path}:${block.position?.start.line}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
  const result = {
    schemaVersion: 1,
    symbols: Object.fromEntries(
      [...symbols].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    ),
  };
  assert(
    !/userTokenProvider/i.test(JSON.stringify(result)),
    'Do not publish internal authentication.'
  );
  return result;
}
