import { visit } from 'unist-util-visit';
import type { Heading } from 'mdast';
import { alignMintlifyHeading, MINTLIFY_HEADING } from '../mdxAnchorSyntax.js';
import type { HeadingInfo } from './types.js';

export function read(heading: Heading, line: string, column: number) {
  const last = heading.children.at(-1);
  // Inspect the original spelling: MDX decodes escaped braces in text nodes.
  const match = last?.type === 'text' ? line.match(MINTLIFY_HEADING) : null;
  let text = '';
  visit(heading, (node) => {
    if (node.type === 'text' || node.type === 'inlineCode') text += node.value;
  });
  return {
    text,
    id: match?.[2],
    start: match ? match[1]!.trimEnd().length : column,
    end: match ? line.length - match[3]!.length : column,
  };
}

export function generate(headings: HeadingInfo[]) {
  // Reserve authored IDs first, including ones later in the file.
  const used = new Set(headings.map((h) => h.id));
  for (const heading of headings) {
    if (heading.id || heading.setext) continue;
    const base =
      heading.text
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/[\s-]+/g, '-')
        .replace(/^-|-$/g, '') || 'section';
    let id = base;
    let suffix = 1;
    while (used.has(id)) id = base + '-' + ++suffix;
    heading.id = id;
    used.add(id);
  }
}

export function write(
  line: string,
  target: HeadingInfo,
  source: HeadingInfo
): string {
  if (!source.id || source.setext || target.setext) return line;
  return alignMintlifyHeading(
    line.slice(0, target.start) +
      ' {#' +
      source.id +
      '}' +
      line.slice(target.end)
  );
}
