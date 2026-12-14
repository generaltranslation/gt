import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Code } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import {
  mdxFromMarkdown,
  type MdxJsxFlowElement,
  type MdxJsxTextElement,
} from 'mdast-util-mdx';
import { visit } from 'unist-util-visit';
import { gfmTable } from 'micromark-extension-gfm-table';
import { mdxjs } from 'micromark-extension-mdxjs';
import core from '../../packages/core/package.json' with { type: 'json' };
import { parseFrontmatter } from './sdk-frontmatter.ts';
import { FRONTMATTER_PATTERN } from './validate-links.ts';

export const coreRoot = resolve(import.meta.dirname, '../../packages/core');

export function parseSdkPage(content: string, path = 'page.mdx') {
  const header = FRONTMATTER_PATTERN.exec(content);
  if (!header?.[1]) return;
  const { sdk } = parseFrontmatter(header[1], path);
  if (!sdk && !content.includes('<SDK') && !content.includes('<Param')) return;
  // Keep both line numbers and source offsets intact for diagnostics and in-place edits.
  const body =
    header[0].replace(/[^\r\n]/g, ' ') + content.slice(header[0].length);
  const tree = fromMarkdown(body, {
    extensions: [mdxjs(), gfmTable()],
    mdastExtensions: [mdxFromMarkdown(), gfmTableFromMarkdown()],
  });
  const blocks: (MdxJsxFlowElement | MdxJsxTextElement)[] = [];
  visit(tree, (node) => {
    if (node.type !== 'mdxJsxFlowElement' && node.type !== 'mdxJsxTextElement')
      return;
    if (node.name?.startsWith('SDK') || node.name === 'Param') {
      blocks.push(node);
      return 'skip';
    }
  });
  if (sdk || blocks.length) return { path, content, tree, blocks };
}

export function shouldCheckExample(block: Code) {
  return (
    (block.lang === 'ts' || block.lang === 'typescript') &&
    !/(?:^|\s)no-check$/.test(block.meta?.trim() ?? '')
  );
}

export type SdkPage = NonNullable<ReturnType<typeof parseSdkPage>>;

export function* sdkPages() {
  assert(
    core.version.startsWith('12.'),
    'Do not check v12 docs against a different SDK major'
  );
  const cwd = resolve(import.meta.dirname, '../en-US');
  for (const file of globSync('**/v12/**/*.mdx', { cwd }).sort()) {
    const path = relative(process.cwd(), resolve(cwd, file));
    const page = parseSdkPage(readFileSync(path, 'utf8'), path);
    if (page) yield page;
  }
}
