import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkFrontmatter from 'remark-frontmatter';
import type { Root } from 'mdast';
import type { HeadingIds } from '../types/index.js';

type HeadingFormat = HeadingIds['format'] | undefined;

/**
 * Custom heading IDs (`## Heading {#id}`) break MDX parsing: remark-mdx passes
 * `{#id}` to acorn. Escaping the braces makes the document parse without
 * changing its line count, so mdast line positions still map 1:1 (columns do
 * not). https://mintlify.com/docs/create/headers#custom-heading-ids
 */

/** A heading line ending in an unescaped `{#id}`. */
export const MINTLIFY_HEADING =
  /^([ \t]*#{1,6}[ \t]+.*)\{#([A-Za-z0-9_-]+)\}((?:[ \t]+#+)?[ \t]*\r?)$/;

/** Matches an opening or closing fenced-code-block marker. */
const CODE_FENCE = /^\s*(`{3,}|~{3,})/;

/** Returns a predicate telling whether a line sits outside a code fence. */
function createFenceTracker(): (line: string) => boolean {
  let inFence = false;
  let fence: string | null = null;

  return (line: string): boolean => {
    const match = line.match(CODE_FENCE);
    if (!match) return !inFence;

    const [, marker = ''] = match;
    if (!inFence) {
      inFence = true;
      fence = marker;
    } else if (
      fence &&
      marker[0] === fence[0] &&
      marker.length >= fence.length
    ) {
      inFence = false;
      fence = null;
    }
    return false;
  };
}

/** Maps over a document's lines, leaving fenced code blocks untouched. */
function mapLinesOutsideCodeFences(
  content: string,
  mapLine: (line: string) => string
): string {
  const isContent = createFenceTracker();
  return content
    .split('\n')
    .map((line) => (isContent(line) ? mapLine(line) : line))
    .join('\n');
}

/**
 * Escapes `## Heading {#id}` to `## Heading \{#id\}` so MDX can parse it.
 */
export function neutralizeAnchorIds(content: string): {
  content: string;
  changed: boolean;
} {
  let changed = false;

  const next = mapLinesOutsideCodeFences(content, (line) => {
    const match = line.match(MINTLIFY_HEADING);
    if (!match) return line;
    changed = true;
    return `${match[1]}\\{#${match[2]}\\}${match[3]}`;
  });

  return { content: next, changed };
}

function markdownProcessor() {
  return unified().use(remarkParse).use(remarkFrontmatter, ['yaml', 'toml']);
}

export function parseMarkdown(content: string): Root {
  return markdownProcessor().parse(content);
}

/**
 * Only Mintlify treats native brace markers as metadata instead of MDX expressions.
 */
export function parseMdx(content: string, format: HeadingFormat): Root {
  const processor = markdownProcessor().use(remarkMdx);
  try {
    return processor.runSync(processor.parse(content)) as Root;
  } catch (error) {
    if (format !== 'mintlify') throw error;
    const { content: neutralized, changed } = neutralizeAnchorIds(content);
    if (!changed) throw error;
    return processor.runSync(processor.parse(neutralized)) as Root;
  }
}

/** JSX serialization can indent headings past Mintlify's three-space limit for native IDs. */
export function alignMintlifyHeading(line: string): string {
  return /^[ \t]{4}/.test(line) ? line.trimStart() : line;
}

export function alignNativeHeadings(
  content: string,
  format: HeadingFormat
): string {
  if (format !== 'mintlify' || !content.includes('{#')) return content;
  return mapLinesOutsideCodeFences(content, (line) =>
    MINTLIFY_HEADING.test(line) ? alignMintlifyHeading(line) : line
  );
}

/** Keep authored escapes for the stringifiers that write text nodes verbatim. */
export function parseMdxForRoundTrip(
  content: string,
  format: HeadingFormat,
  filePath: string
): Root {
  let ast: Root;
  try {
    // The URL and asset passes also handle JSX-style attributes in Markdown.
    ast = parseMdx(content, format);
  } catch (error) {
    if (!filePath.endsWith('.md')) throw error;
    ast = parseMarkdown(content);
  }
  if (!content.includes('\\')) return ast;

  const lines = content.split('\n');
  visit(ast, 'heading', (heading) => {
    visit(heading, 'text', (node) => {
      if (!node.position) return;
      const { start, end } = node.position;
      const raw = lines
        .slice(start.line - 1, end.line)
        .map((line, index, parts) =>
          line.slice(
            index === 0 ? start.column - 1 : 0,
            index === parts.length - 1 ? end.column - 1 : undefined
          )
        )
        .join('\n')
        .replace(/\n[ \t>]*/g, '\n');
      if (!raw.includes('\\')) return;
      // Keep Markdown escapes, but let escapeHtmlInTextNodes encode HTML punctuation once.
      node.value = raw.replace(/\\(\\|[<>&"'`])/g, (escape, char) =>
        char === '\\' ? escape : char
      );
    });
  });
  return ast;
}
