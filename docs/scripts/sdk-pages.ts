import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { mdxFromMarkdown } from 'mdast-util-mdx';
import { gfmTable } from 'micromark-extension-gfm-table';
import { mdxjs } from 'micromark-extension-mdxjs';
import { parse } from 'yaml';
import core from '../../packages/core/package.json' with { type: 'json' };
import { isRecord, isStringArray } from './json.ts';
import { FRONTMATTER_PATTERN } from './validate-links.ts';

export const coreRoot = resolve(import.meta.dirname, '../../packages/core');

export function parseSdkPage(content: string) {
  const header = FRONTMATTER_PATTERN.exec(content);
  assert(header?.[1], 'Missing frontmatter');
  const metadata: unknown = parse(header[1]);
  assert(
    isRecord(metadata) && isRecord(metadata.sdk),
    'Missing sdk frontmatter'
  );
  const { from, symbol, infer } = metadata.sdk;
  assert(
    typeof from === 'string' && typeof symbol === 'string',
    'Expected sdk.from and sdk.symbol'
  );
  const types =
    from === 'generaltranslation/api' ? 'optionTypes' : 'parameterTypes';
  assert(
    isStringArray(infer) &&
      infer.length > 0 &&
      infer.every((key) => [types, 'optionality', 'returnType'].includes(key)),
    'Invalid sdk.infer'
  );
  // Keep both line numbers and source offsets intact for diagnostics and in-place edits.
  const body =
    header[0].replace(/[^\r\n]/g, ' ') + content.slice(header[0].length);
  const tree = fromMarkdown(body, {
    extensions: [mdxjs(), gfmTable()],
    mdastExtensions: [mdxFromMarkdown(), gfmTableFromMarkdown()],
  });
  return { content, tree, from, symbol, infer };
}

export function sdkPages() {
  assert(
    core.version.startsWith('12.'),
    'Do not check v12 docs against a different SDK major'
  );
  const reference = resolve(
    import.meta.dirname,
    '../en-US/platform/core/v12/reference'
  );
  const translation = 'gt-class-methods/translation';
  return [
    'api-client',
    `${translation}/translate`,
    `${translation}/translate-many`,
  ].map((name) => {
    const path = resolve(reference, `${name}.mdx`);
    return { path, ...parseSdkPage(readFileSync(path, 'utf8')) };
  });
}
