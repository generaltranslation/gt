import { readFileSync } from 'node:fs';
import type { MessageTree } from '@generaltranslation/icu';
import {
  icuToMessage,
  messageTreeToIcu,
} from '@generaltranslation/icu/convert';
import { describe, expect, it } from 'vitest';
import { hashSource } from '../hashSource';
import type { MessageTreeHashMetadata } from '../types';

type TreeWireFormatFixture = {
  name: string;
  template: string;
  options: MessageTreeHashMetadata;
  tree: MessageTree;
  hash: string;
};

const fixtures: TreeWireFormatFixture[] = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../test-fixtures/message-tree-wire-format.json',
      import.meta.url
    ),
    'utf8'
  )
);

const fixtureTree = (name: string) =>
  fixtures.find((fixture) => fixture.name === name)!.tree;

const hashTree = (
  tree: MessageTree,
  metadata: MessageTreeHashMetadata = {},
  hashFunction?: (input: string) => string
) =>
  hashSource(
    { source: tree, dataFormat: 'MESSAGE_TREE', ...metadata },
    hashFunction
  );

describe('hashSource with MESSAGE_TREE', () => {
  it.each(fixtures)('$name: $template', ({ tree, options, hash }) => {
    expect(hashTree(tree, options)).toBe(hash);
  });

  it('ignores object key order', () => {
    const tree = fixtureTree('plural-exact-key-order');
    const reordered = JSON.parse(JSON.stringify(tree), (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value
    );
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(tree));
    expect(hashTree(reordered)).toBe(hashTree(tree));
  });

  it('hashes context only when non-empty', () => {
    const tree = fixtureTree('plain-literal');
    expect(hashTree(tree, { context: '' })).toBe(hashTree(tree));
  });

  it('hashes the absolute maxChars, including zero', () => {
    const tree = fixtureTree('plain-literal');
    expect(hashTree(tree, { maxChars: 0 })).not.toBe(hashTree(tree));
  });

  it('hashes requiresReview only when true', () => {
    const tree = fixtureTree('plain-literal');
    expect(hashTree(tree, { requiresReview: false })).toBe(hashTree(tree));
  });

  it('hashes explicitly undefined metadata like absent metadata', () => {
    const tree = fixtureTree('plain-literal');
    expect(
      hashTree(tree, {
        context: undefined,
        maxChars: undefined,
        requiresReview: undefined,
      })
    ).toBe(hashTree(tree));
  });

  it.each([
    ['Save', {}],
    ["Don't save", {}],
    ['Save', { context: 'button' }],
    ['Read more about pricing', { maxChars: 12 }],
    ['Delete account', { requiresReview: true }],
  ] satisfies [string, MessageTreeHashMetadata][])(
    'hashes plain text %j with %j as the ICU message it reads as',
    (text, metadata) => {
      expect(hashTree(text, metadata)).toBe(
        hashSource({ source: text, dataFormat: 'ICU', ...metadata })
      );
    }
  );

  it('keeps the pre-message-tree hash of plain text', () => {
    expect(hashTree('Hello, world')).toBe('2aea9d3fbbe982b6');
  });

  it.each([
    'Use {braces}',
    'Close }',
    'Hello <b>world</b>',
    'Hi </b>',
    "It''s",
    "Arrow '<'",
    "Arrow '>'",
  ])('hashes text with ICU syntax %j as a tree', (text) => {
    expect(hashTree(text)).not.toBe(
      hashSource({ source: text, dataFormat: 'ICU' })
    );
    expect(hashTree(text, {}, (input) => input)).toBe(
      JSON.stringify({ dataFormat: 'MESSAGE_TREE', source: text })
    );
  });

  it('hashes only text that ICU reads as itself as ICU', () => {
    const alphabet = ['a', "'", '{', '}', '<', '>', '/', '#', ' '];
    let texts = [''];
    for (let length = 1; length <= 4; length++) {
      texts = texts.flatMap((text) => alphabet.map((char) => text + char));
      for (const text of texts) {
        if (hashTree(text) !== hashSource({ source: text, dataFormat: 'ICU' }))
          continue;
        expect(icuToMessage(text).tree).toBe(text);
        expect(messageTreeToIcu(text)).toBe(text);
      }
    }
  });

  it('hashes a tree with placeholders as a tree', () => {
    expect(hashTree(['Hi ', ['name']])).not.toBe(
      hashSource({ source: 'Hi {name}', dataFormat: 'ICU' })
    );
  });

  it('hashes the tree with its format, like any other source', () => {
    expect(hashTree(['Hi', ['name']], {}, (input) => input)).toBe(
      '{"dataFormat":"MESSAGE_TREE","source":["Hi",["name"]]}'
    );
  });
});
