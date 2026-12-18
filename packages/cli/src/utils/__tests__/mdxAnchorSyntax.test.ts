import { describe, it, expect } from 'vitest';
import {
  neutralizeAnchorIds,
  parseMdx,
  parseMdxForRoundTrip,
} from '../mdxAnchorSyntax.js';
import { visit } from 'unist-util-visit';

describe('mdxAnchorSyntax', () => {
  describe('neutralizeAnchorIds', () => {
    it('escapes custom heading IDs so MDX can parse them', () => {
      const { content, changed } = neutralizeAnchorIds('## Foo {#bar}');
      expect(changed).toBe(true);
      expect(content).toBe('## Foo \\{#bar\\}');
    });

    it('reports no change for a document without custom heading IDs', () => {
      const input = '## Foo\n\nSome {expression} here.\n';
      const { content, changed } = neutralizeAnchorIds(input);
      expect(changed).toBe(false);
      expect(content).toBe(input);
    });

    it('leaves already-escaped anchors alone', () => {
      const { content, changed } = neutralizeAnchorIds('## Foo \\{#bar\\}');
      expect(changed).toBe(false);
      expect(content).toBe('## Foo \\{#bar\\}');
    });

    it('does not touch heading-like lines inside fenced code blocks', () => {
      const input = '```sh\n# comment {#not-an-anchor}\n```\n';
      expect(neutralizeAnchorIds(input).changed).toBe(false);
    });

    it('handles headings indented inside JSX blocks', () => {
      const input =
        '<Tabs>\n  <Tab title="x">\n\n    ## Foo {#bar}\n\n  </Tab>\n</Tabs>';
      const { content, changed } = neutralizeAnchorIds(input);
      expect(changed).toBe(true);
      expect(content).toContain('    ## Foo \\{#bar\\}');
    });

    it('preserves line count so node line positions stay valid', () => {
      const input = '# A {#a}\n\n## B {#b}\n\ntext\n';
      expect(neutralizeAnchorIds(input).content.split('\n')).toHaveLength(
        input.split('\n').length
      );
    });
  });

  describe('parseMdx', () => {
    it('parses a document that uses custom heading IDs', () => {
      const ast = parseMdx('## Foo {#bar}\n', 'mintlify');
      const texts: string[] = [];
      visit(ast, 'heading', (node) => {
        visit(node, 'text', (t: { value: string }) => texts.push(t.value));
      });
      expect(texts).toEqual(['Foo {#bar}']);
    });

    it('reports correct line positions for anchored headings in JSX', () => {
      const ast = parseMdx(
        '<Tabs>\n  <Tab title="x">\n\n## Foo {#bar}\n\n  </Tab>\n</Tabs>\n',
        'mintlify'
      );
      const lines: number[] = [];
      visit(ast, 'heading', (node) => lines.push(node.position!.start.line));
      expect(lines).toEqual([4]);
    });

    it('still throws for genuinely invalid MDX', () => {
      expect(() => parseMdx('<Foo {...bad syntax} />\n', 'mintlify')).toThrow();
    });
  });

  it('distinguishes authored escapes from braces escaped only for parsing', () => {
    const ast = parseMdxForRoundTrip(
      '## A {#a}\n\n## B \\{#b\\}\n',
      'mintlify',
      'test.mdx'
    );
    const texts: string[] = [];
    visit(ast, 'text', (node) => {
      texts.push(node.value);
    });
    expect(texts).toEqual(['A {#a}', 'B \\{#b\\}']);
  });
});
