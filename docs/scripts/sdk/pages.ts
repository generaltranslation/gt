import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import type { Code } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { mdxFromMarkdown } from 'mdast-util-mdx';
import { visit } from 'unist-util-visit';
import { gfmTable } from 'micromark-extension-gfm-table';
import { mdxjs } from 'micromark-extension-mdxjs';
import { parseFrontmatter } from './frontmatter.ts';
import { FRONTMATTER_PATTERN } from '../validate-links.ts';

type Region = {
  kind: 'parameters' | 'properties' | 'returns' | 'call';
  from: string;
  symbol: string;
  line: number;
  start: number;
  end: number;
};

export function parseSdkPage(content: string, path = 'page.mdx') {
  const header = FRONTMATTER_PATTERN.exec(content);
  if (!header?.[1]) return;
  const { sdk } = parseFrontmatter(header[1], path);
  if (!sdk && !content.includes('sdk:') && !content.includes('/sdk')) return;
  // Keep both line numbers and source offsets intact for diagnostics and in-place edits.
  const body =
    header[0].replace(/[^\r\n]/g, ' ') + content.slice(header[0].length);
  const tree = fromMarkdown(body, {
    extensions: [mdxjs(), gfmTable()],
    mdastExtensions: [mdxFromMarkdown(), gfmTableFromMarkdown()],
  });
  const blocks: Region[] = [];
  let open: Omit<Region, 'end'> | undefined;
  let hasTable = false;
  visit(tree, (node, _, parent) => {
    if (open && parent === tree && node.type === 'table') {
      assert(
        !hasTable && open.kind !== 'returns',
        `${path}:${open.line}: Move authored tables outside the SDK region.`
      );
      hasTable = true;
    }
    if (node.type !== 'mdxFlowExpression' && node.type !== 'mdxTextExpression')
      return;
    if (!/^\/\*\s*\/?sdk\b/.test(node.value)) return;
    const position = node.position;
    const where = path + ':' + position?.start.line;
    assert(
      parent === tree &&
        position?.start.column === 1 &&
        position.end.offset !== undefined &&
        position.start.offset !== undefined,
      where + ': Put SDK markers on their own lines.'
    );
    if (node.value === '/* /sdk */') {
      assert(open, where + ': Unexpected SDK end marker.');
      const end = position.start.offset;
      // A misplaced closing marker must not let regeneration overwrite authored prose.
      const body = content.slice(open.start, end).trim();
      assert(
        !body ||
          body
            .split(/\r?\n/)
            .every(
              (line) =>
                !line ||
                line.startsWith('| ') ||
                line.startsWith('**Returns:** ')
            ),
        where + ': Move authored content outside the SDK region.'
      );
      blocks.push({ ...open, end });
      open = undefined;
      return;
    }
    assert(!open, where + ': Nested SDK marker.');
    const match = /^\/\* sdk:(\w+) ([\w@/-]+)#([\w$.]+) \*\/$/.exec(node.value);
    const kind = match?.[1];
    assert(
      match?.[2] &&
        match[3] &&
        (kind === 'call' ||
          kind === 'parameters' ||
          kind === 'properties' ||
          kind === 'returns'),
      where + ': Invalid SDK marker.'
    );
    hasTable = false;
    open = {
      kind,
      from: match[2],
      symbol: match[3],
      start: position.end.offset,
      line: position.start.line,
    };
  });
  if (open)
    throw new Error(path + ':' + open.line + ': Missing SDK end marker.');
  if (!sdk && !blocks.length) return;
  assert(
    !/userTokenProvider/i.test(content),
    path + ': Do not publish internal authentication.'
  );
  return { path, content, tree, blocks };
}

export function shouldCheckExample(block: Code) {
  return (
    (block.lang === 'ts' || block.lang === 'typescript') &&
    !/(?:^|\s)no-check$/.test(block.meta?.trim() ?? '')
  );
}

export type SdkPage = NonNullable<ReturnType<typeof parseSdkPage>>;

export function* sdkPages() {
  const cwd = resolve(import.meta.dirname, '../../en-US');
  for (const file of globSync('**/v12/**/*.mdx', { cwd }).sort()) {
    const path = relative(process.cwd(), resolve(cwd, file));
    const page = parseSdkPage(readFileSync(path, 'utf8'), path);
    if (page) yield page;
  }
}
