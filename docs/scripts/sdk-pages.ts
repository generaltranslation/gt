import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Code } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { mdxFromMarkdown } from 'mdast-util-mdx';
import { gfmTable } from 'micromark-extension-gfm-table';
import { mdxjs } from 'micromark-extension-mdxjs';
import core from '../../packages/core/package.json' with { type: 'json' };
import { parseFrontmatter } from './sdk-frontmatter.ts';
import { FRONTMATTER_PATTERN } from './validate-links.ts';

export const coreRoot = resolve(import.meta.dirname, '../../packages/core');

export function parseSdkPage(content: string, path = 'page.mdx') {
  const header = FRONTMATTER_PATTERN.exec(content);
  if (!header?.[1]) return;
  const { sdk, problem } = parseFrontmatter(header[1], path);
  if (!sdk) return;
  // Keep both line numbers and source offsets intact for diagnostics and in-place edits.
  const body =
    header[0].replace(/[^\r\n]/g, ' ') + content.slice(header[0].length);
  const tree = fromMarkdown(body, {
    extensions: [mdxjs(), gfmTable()],
    mdastExtensions: [mdxFromMarkdown(), gfmTableFromMarkdown()],
  });
  return { path, content, tree, sdk, problem };
}

export function shouldCheckExample(block: Code) {
  return (
    (block.lang === 'ts' || block.lang === 'typescript') &&
    !/(?:^|\s)no-check$/.test(block.meta?.trim() ?? '')
  );
}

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
