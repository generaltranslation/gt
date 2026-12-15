import { visit } from 'unist-util-visit';
import type { Heading } from 'mdast';
import { logger } from '../console/logger.js';
import type { HeadingIds } from '../types/index.js';
import {
  alignMintlifyHeading,
  MINTLIFY_HEADING,
  parseMarkdown,
  parseMdx,
} from './mdxAnchorSyntax.js';

interface HeadingInfo {
  depth: number;
  line: number;
  text: string;
  id?: string;
  /** Columns delimiting the marker, or its insertion point before closing hashes. */
  start: number;
  end: number;
  setext: boolean;
}

function readMintlifyHeading(heading: Heading, line: string, column: number) {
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

function readHeadings(
  content: string,
  fileType: 'md' | 'mdx',
  format: HeadingIds['format']
): HeadingInfo[] {
  const ast =
    fileType === 'md' ? parseMarkdown(content) : parseMdx(content, format);
  const lines = content.split('\n');
  const headings: HeadingInfo[] = [];
  visit(ast, 'heading', (heading) => {
    const end = heading.children.at(-1)?.position?.end;
    if (!end || !heading.position) return;
    const line = end.line - 1;
    headings.push({
      depth: heading.depth,
      line,
      setext: heading.position.start.line !== heading.position.end.line,
      ...readMintlifyHeading(heading, lines[line]!, end.column - 1),
    });
  });
  return headings;
}

function assignMintlifyIds(headings: HeadingInfo[]) {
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

/** Restore the source renderer's link targets without reformatting the translated document. */
export function addExplicitAnchorIds(
  source: string,
  translated: string,
  options: HeadingIds,
  fileType: 'md' | 'mdx',
  translatedPath: string
): string {
  const originals = readHeadings(source, fileType, options.format);
  const targets = readHeadings(translated, fileType, options.format);
  if (
    originals.length !== targets.length ||
    originals.some((h, i) => h.depth !== targets[i]?.depth)
  ) {
    logger.warn(
      `Skipping heading IDs for ${translatedPath}: heading counts or levels differ from the source.`
    );
    return translated;
  }
  if (options.mode === 'generate') assignMintlifyIds(originals);
  const lines = translated.split('\n');
  for (const [index, target] of targets.entries()) {
    const original = originals[index]!;
    if (!original.id || original.setext || target.setext) continue;
    const line = lines[target.line]!;
    const marker = ' {#' + original.id + '}';
    lines[target.line] = alignMintlifyHeading(
      line.slice(0, target.start) + marker + line.slice(target.end)
    );
  }
  return lines.join('\n');
}
