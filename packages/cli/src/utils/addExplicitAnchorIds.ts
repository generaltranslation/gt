import { visit } from 'unist-util-visit';
import { logger } from '../console/logger.js';
import type { HeadingIds } from '../types/index.js';
import { parseMarkdown, parseMdx } from './mdxAnchorSyntax.js';
import type { HeadingInfo } from './headingIds/types.js';
import * as mintlify from './headingIds/mintlify.js';
import * as fumadocs from './headingIds/fumadocs.js';

const conventions = { mintlify, fumadocs };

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
      ...conventions[format].read(heading, lines[line]!, end.column - 1),
    });
  });
  return headings;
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
  const convention = conventions[options.format];
  if (options.mode === 'generate') convention.generate(originals);
  const lines = translated.split('\n');
  for (const [index, target] of targets.entries()) {
    lines[target.line] = convention.write(
      lines[target.line]!,
      target,
      originals[index]!
    );
  }
  return lines.join('\n');
}
