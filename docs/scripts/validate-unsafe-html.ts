/**
 * Validate that MDX files render no unsafe HTML elements and run no code.
 *
 * The site compiles these pages in its production build, so an import, an
 * export or an expression in a page is code that runs there. Review is still
 * what decides whether a page is safe; this stops the forms a review can miss.
 *
 * The validator parses MDX instead of scanning its source text so literal
 * examples inside fenced and inline code remain valid documentation.
 *
 * Usage: node scripts/validate-unsafe-html.ts
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { relative, resolve, join } from 'path';
import { fileURLToPath } from 'url';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { mdxFromMarkdown } from 'mdast-util-mdx';
import { mdxjs } from 'micromark-extension-mdxjs';
import { visit } from 'unist-util-visit';
import { stripFrontmatter } from './validate-links.ts';

const CONTENT_ROOT = resolve(import.meta.dirname, '..', '..');
const CONTENT_DIRS = ['docs'];
const UNSAFE_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'style']);

interface Estree {
  body: {
    type: string;
    expression?: {
      type: string;
      elements?: ({ type: string; value?: unknown } | null)[];
    };
  }[];
}

interface AstAttribute {
  type: string;
  name?: string;
  value?: string | { data?: { estree?: Estree } } | null;
}

interface AstNode {
  type: string;
  name?: string | null;
  url?: string;
  attributes?: AstAttribute[];
  data?: { estree?: Estree };
  position?: {
    start: {
      line: number;
      column: number;
    };
  };
}

export interface UnsafeHtmlFinding {
  /** What the page contains, worded to follow "must not contain". */
  found: string;
  line: number;
  column: number;
}

// Browsers ignore whitespace and control characters inside a URL scheme.
function isJavascriptUrl(url: string): boolean {
  return /^javascript:/i.test(url.replace(/[\s\u0000-\u001f]/g, ''));
}

// `items={['npm', 'pnpm']}` is data; any other expression is code.
function isStringArray(estree: Estree | undefined): boolean {
  const expression =
    estree?.body.length === 1 ? estree.body[0].expression : undefined;
  return (
    expression?.type === 'ArrayExpression' &&
    (expression.elements ?? []).every(
      (element) =>
        element?.type === 'Literal' && typeof element.value === 'string'
    )
  );
}

/**
 * Find what a page must not contain: unsafe elements, code, and javascript: URLs.
 *
 * Code and inlineCode nodes are never inspected because their contents render
 * as text.
 */
export function findUnsafeHtml(source: string): UnsafeHtmlFinding[] {
  const tree = fromMarkdown(stripFrontmatter(source), {
    extensions: [mdxjs()],
    mdastExtensions: [mdxFromMarkdown()],
  });
  const findings: UnsafeHtmlFinding[] = [];

  visit(tree, (node) => {
    const candidate = node as AstNode;
    const add = (found: string): void => {
      findings.push({
        found,
        line: candidate.position?.start.line ?? 1,
        column: candidate.position?.start.column ?? 1,
      });
    };

    if (candidate.type === 'mdxjsEsm') {
      add('an import or export');
    } else if (
      candidate.type === 'mdxFlowExpression' ||
      candidate.type === 'mdxTextExpression'
    ) {
      // A comment, `{/* ... */}`, parses to a program with no statements.
      if (candidate.data?.estree?.body.length !== 0) add('a {expression}');
    } else if (candidate.url !== undefined && isJavascriptUrl(candidate.url)) {
      add('a javascript: URL');
    } else if (
      candidate.type === 'mdxJsxFlowElement' ||
      candidate.type === 'mdxJsxTextElement'
    ) {
      const tag = candidate.name?.toLowerCase();
      if (tag && UNSAFE_TAGS.has(tag)) add(`<${tag}> elements`);

      for (const attribute of candidate.attributes ?? []) {
        if (attribute.type === 'mdxJsxExpressionAttribute') {
          add('a {...spread} attribute');
        } else if (typeof attribute.value === 'string') {
          if (isJavascriptUrl(attribute.value)) add('a javascript: URL');
        } else if (
          attribute.value &&
          !isStringArray(attribute.value.data?.estree)
        ) {
          add(`an expression in the ${attribute.name} attribute`);
        }
      }
    }
  });

  return findings;
}

function findMdxFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];

  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...findMdxFiles(path));
    } else if (entry.isFile() && entry.name.endsWith('.mdx')) {
      files.push(path);
    }
  }
  return files;
}

function main(): void {
  const files = CONTENT_DIRS.flatMap((directory) =>
    findMdxFiles(join(CONTENT_ROOT, directory))
  );
  let findingCount = 0;
  let parseErrorCount = 0;

  for (const file of files) {
    const relativePath = relative(CONTENT_ROOT, file);

    try {
      const findings = findUnsafeHtml(readFileSync(file, 'utf8'));
      for (const finding of findings) {
        findingCount++;
        console.error(
          `::error file=${relativePath},line=${finding.line},col=${finding.column}::` +
            `MDX files must not contain ${finding.found}.`
        );
      }
    } catch (error) {
      parseErrorCount++;
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        `::error file=${relativePath}::Unable to parse MDX while checking unsafe HTML: ${message}`
      );
    }
  }

  if (findingCount > 0 || parseErrorCount > 0) {
    console.error(
      `\nUnsafe HTML validation failed with ${findingCount} finding(s)` +
        ` and ${parseErrorCount} parse error(s).`
    );
    process.exit(1);
  }

  console.log(`Validated ${files.length} MDX files for unsafe HTML.`);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main();
}
