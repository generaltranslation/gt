/**
 * validate-links.ts
 *
 * CI script that validates all internal links in MDX content files and in
 * the sidebar entries of meta.json files. A page that is not valid MDX fails.
 * Parses MDX into an AST, extracts links and headings, then checks:
 *   1. Root-relative and same-origin absolute links resolve to actual files
 *   2. Anchor fragments (#heading) exist in the target file
 *   3. Same-page anchors (#heading) exist in the current file
 *
 * Locale prefixes are optional — middleware auto-fills them.
 * e.g. /docs/next/intro and /en-US/docs/next/intro are both valid.
 *
 * Usage: node scripts/validate-links.ts [--verbose]
 */

import { readFileSync, existsSync, readdirSync } from 'fs';
import { join, relative, extname, resolve, sep } from 'path';
import { fileURLToPath } from 'url';
import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { mdxFromMarkdown } from 'mdast-util-mdx';
import { mdxjs } from 'micromark-extension-mdxjs';
import { visit } from 'unist-util-visit';
import GithubSlugger from 'github-slugger';
import { LineCounter, isScalar, isSeq, parseDocument } from 'yaml';
import { isRecord, isStringArray } from './json.ts';
import publicSpec from '@generaltranslation/api/spec/openapi.json' with { type: 'json' };
import { docsVersions } from './versions.ts';

// ─── Configuration ──────────────────────────────────────────────────────────

/** Root of the repository (two levels up from docs/scripts/) */
const CONTENT_ROOT = join(import.meta.dirname, '..', '..');

/** Directories containing MDX content to validate */
const CONTENT_DIRS = ['docs'];

/** Known locale codes that may appear as path prefixes */
const LOCALE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;

const VERBOSE = process.argv.includes('--verbose');
const CONTENT_ORIGIN = 'https://generaltranslation.com';
const MACHINE_DOC_SCOPES = [
  'overview',
  'platform',
  'platform/dashboard',
  'platform/locadex',
  'platform/core',
  'platform/openapi',
  'cli',
  'react',
  'vue',
  'node',
  'python',
  'integrations',
];
const GENERATED_DOC_ROUTES = new Set([
  '/docs/llms.txt',
  '/docs/llms-index.txt',
  '/docs/llms-full.txt',
  '/docs/platform/openapi/llms-full.txt',
  ...MACHINE_DOC_SCOPES.map((scope) => `/docs/${scope}/llms.txt`),
]);
const GENERATED_ROOT_ROUTES = new Set([
  '/AGENTS.md',
  '/agent-prompt.md',
  '/llms.txt',
  '/llms-index.txt',
  '/llms-full.txt',
  '/openapi.yaml',
  '/sitemap.md',
  '/sitemap.xml',
]);
const OPENAPI_PAGES = new Set(
  publicSpec['x-docs-nav'].flatMap(({ pages }) =>
    pages.map((slug) => '/docs/platform/openapi/reference/' + slug)
  )
);
// Historical specs live only in gt-cloud, so only their URL shape can be checked here.
const VERSIONED_OPENAPI_PAGE =
  /^\/docs\/platform\/openapi\/reference\/versions\/\d{4}-\d{2}-\d{2}\.v\d+\/(?!versions\/)[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ─── Types ──────────────────────────────────────────────────────────────────

interface FileInfo {
  /** Absolute path to the file */
  absPath: string;
  /** Path relative to content root */
  relPath: string;
  /** Set of heading slugs in this file (lowercased, github-style) */
  headings: Set<string>;
  /** Why the file is not valid MDX, if it is not */
  parseError?: string;
}

interface LinkError {
  /** File containing the broken link */
  file: string;
  /** Line number (1-indexed) */
  line: number;
  /** Column number (1-indexed) */
  column: number;
  /** The raw link text */
  link: string;
  /** Human-readable reason the link is broken */
  reason: string;
}

// ─── File Index ─────────────────────────────────────────────────────────────

/**
 * Maps a URL path (e.g. "/docs/next/introduction") to its FileInfo.
 * Built once at startup for fast lookups.
 */
type FileIndex = Map<string, FileInfo>;

/**
 * Recursively find the files in a directory that `matches` accepts.
 */
function findFiles(dir: string, matches: (name: string) => boolean): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findFiles(fullPath, matches));
    } else if (matches(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Convert a file path to the URL path it would be served at.
 *
 * docs/en-US/next/introduction.mdx → /docs/next/introduction
 * blog/en-US/my-post.mdx → /blog/my-post
 * devlog/en-US/v1.mdx → /devlog/v1
 *
 * The locale segment (e.g. en-US) is stripped since links don't require it.
 * Index files (index.mdx) map to the directory path.
 */
export function filePathToUrlPath(relPath: string): string {
  // Remove .mdx extension
  const urlPath = relPath.replace(/\.mdx$/, '');

  // Split into segments, dropping route-group folders like
  // "(frameworks)" — fumadocs excludes them from URLs
  const segments = urlPath
    .split('/')
    .filter((segment) => !(segment.startsWith('(') && segment.endsWith(')')));

  // Remove locale segment (second segment for docs/, first-level for blog/devlog)
  // Pattern: docs/en-US/... or blog/en-US/...
  if (segments[1] && LOCALE_PATTERN.test(segments[1])) {
    segments.splice(1, 1);
  }

  // Strip trailing /index for index files
  if (segments[segments.length - 1] === 'index') {
    segments.pop();
  }

  return '/' + segments.join('/');
}

// The closing delimiter is a line of its own, so `---` inside a value does not end the frontmatter.
export const FRONTMATTER_PATTERN =
  /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?=\r?\n|$)/;

/**
 * Blank out the YAML frontmatter of MDX content, keeping its line count so positions stay correct.
 */
export function stripFrontmatter(content: string): string {
  const frontmatter = FRONTMATTER_PATTERN.exec(content)?.[0];
  if (frontmatter === undefined) return content;
  return (
    '\n'.repeat(frontmatter.split('\n').length - 1) +
    content.slice(frontmatter.length)
  );
}

/**
 * Extract heading slugs from MDX content using GitHub-style slugging.
 * Supports custom heading IDs via [#id] syntax (e.g. ## My Heading [#custom-id]).
 */
export function extractHeadings(content: string | Root): Set<string> {
  const slugger = new GithubSlugger();
  const headings = new Set<string>();

  const addHeading = (headingText: string): void => {
    // Check for custom ID: ## Heading text [#custom-id]
    const customIdMatch = headingText.match(/\[#([^\]]+)\]\s*$/);
    if (customIdMatch?.[1]) {
      headings.add(customIdMatch[1]);
      // Also add the github-slugged version of the full text (some links might use it)
      headings.add(slugger.slug(headingText.replace(/\s*\[#[^\]]+\]\s*$/, '')));
    } else {
      headings.add(slugger.slug(headingText));
    }
  };

  // Headings inside code examples are code nodes, so they are not anchors.
  const tree = typeof content === 'string' ? parseBody(content) : content;
  visit(tree, 'heading', (node) => {
    let text = '';
    visit(node, ['text', 'inlineCode'] as const, (child) => {
      text += child.value;
    });
    addHeading(text.trim());
  });

  return headings;
}

// The frontmatter is masked because YAML such as `title: "<T>"` is not valid MDX.
function parseBody(content: string) {
  return fromMarkdown(stripFrontmatter(content), {
    extensions: [mdxjs()],
    mdastExtensions: [mdxFromMarkdown()],
  });
}

/**
 * Build the file index: scan all content directories and map URL paths to file info.
 */
function buildFileIndex(root: string): FileIndex {
  const fileIndex: FileIndex = new Map();
  for (const dir of CONTENT_DIRS) {
    const absDir = join(root, dir);
    const files = findFiles(absDir, (name) => extname(name) === '.mdx');

    for (const absPath of files) {
      // URL paths are built from `/`-separated segments on every platform.
      const relPath = relative(root, absPath).split(sep).join('/');
      const urlPath = filePathToUrlPath(relPath);
      const content = readFileSync(absPath, 'utf-8');
      let headings = new Set<string>();
      let parseError: string | undefined;
      try {
        headings = extractHeadings(content);
      } catch (error) {
        parseError = error instanceof Error ? error.message : String(error);
      }

      if (fileIndex.has(urlPath))
        throw new Error(
          `Duplicate route ${urlPath}: ${fileIndex.get(urlPath)?.relPath} and ${relPath}`
        );
      fileIndex.set(urlPath, { absPath, relPath, headings, parseError });

      if (VERBOSE) {
        console.log(`  indexed: ${urlPath} (${headings.size} headings)`);
      }
    }
  }
  return fileIndex;
}

// ─── Link Extraction & Validation ───────────────────────────────────────────

/**
 * Normalize root-relative and same-origin links for internal validation.
 * Query strings do not affect file or anchor resolution.
 */
export function normalizeInternalLink(href: string): string | null {
  let normalized = href;
  if (href === CONTENT_ORIGIN || href.startsWith(`${CONTENT_ORIGIN}/`)) {
    normalized = href.slice(CONTENT_ORIGIN.length);
  }

  if (!normalized.startsWith('/') && !normalized.startsWith('#')) {
    return null;
  }

  const hashIndex = normalized.indexOf('#');
  const fragment = hashIndex >= 0 ? normalized.slice(hashIndex) : '';
  const pathAndQuery =
    hashIndex >= 0 ? normalized.slice(0, hashIndex) : normalized;
  const queryIndex = pathAndQuery.indexOf('?');
  const path =
    queryIndex >= 0 ? pathAndQuery.slice(0, queryIndex) : pathAndQuery;

  return `${path}${fragment}`;
}

export function isGeneratedMachineRoute(path: string): boolean {
  const normalized = stripLocale(path);
  return (
    GENERATED_DOC_ROUTES.has(normalized) ||
    GENERATED_ROOT_ROUTES.has(normalized)
  );
}

export function isGeneratedDocPage(path: string): boolean {
  const normalized = stripLocale(path);
  return (
    OPENAPI_PAGES.has(normalized) || VERSIONED_OPENAPI_PAGE.test(normalized)
  );
}

export function isMachineRouteCandidate(path: string): boolean {
  const normalized = stripLocale(path);
  return (
    /^\/agents[^/]*\.md$/i.test(normalized) ||
    /^\/llms[^/]*\.txt$/.test(normalized) ||
    /^\/(?:openapi[^/]*\.ya?ml|sitemap[^/]*\.(?:md|xml))$/.test(normalized) ||
    /^\/docs\/(?:.+\/)?llms[^/]*\.txt$/.test(normalized)
  );
}

type ExtractedLink = { link: string; line: number; column: number };

/**
 * Extract all internal links from an MDX file.
 */
function extractLinks(content: string): ExtractedLink[] {
  const links = extractRelatedLinks(content);
  const tree = parseBody(content);

  // Markdown links, inline or by reference: [text](url), and [label]: url
  visit(tree, ['link', 'definition'] as const, (node) => {
    const link = normalizeInternalLink(node.url);
    if (link) {
      links.push({
        link,
        line: node.position?.start?.line ?? 0,
        column: node.position?.start?.column ?? 0,
      });
    }
  });

  // JSX href attributes (e.g. <a href="/..."> or <Card href="/...">) in the rendered body; code examples are code nodes, not elements.
  visit(tree, ['mdxJsxFlowElement', 'mdxJsxTextElement'] as const, (node) => {
    for (const attribute of node.attributes) {
      if (
        attribute.type !== 'mdxJsxAttribute' ||
        attribute.name !== 'href' ||
        typeof attribute.value !== 'string'
      ) {
        continue;
      }
      const link = normalizeInternalLink(attribute.value);
      if (link) {
        links.push({
          link,
          line: node.position?.start?.line ?? 0,
          column: node.position?.start?.column ?? 0,
        });
      }
    }
  });

  return links;
}

/** The site renders each `related.links` entry in the frontmatter as a card linking to that page. */
function extractRelatedLinks(content: string): ExtractedLink[] {
  const frontmatter = FRONTMATTER_PATTERN.exec(content)?.[1];
  if (frontmatter === undefined) return [];

  // validate-docs-structure reports frontmatter that is not valid YAML.
  const lineCounter = new LineCounter();
  const hrefs = parseDocument(frontmatter, { lineCounter }).getIn(
    ['related', 'links'],
    true
  );
  if (!isSeq(hrefs)) return [];

  return hrefs.items.flatMap((href) => {
    if (!isScalar(href) || typeof href.value !== 'string' || !href.range) {
      return [];
    }
    // A card is built from the target page, so every entry has to be a path on the site.
    const link = normalizeInternalLink(href.value) ?? href.value;
    const { line, col } = lineCounter.linePos(href.range[0]);
    // Line 1 is the opening `---`.
    return [{ link, line: line + 1, column: col }];
  });
}

/** A `pages` entry of a meta.json written as `[Title](/docs/...)` is a sidebar link to another section. */
function extractSidebarLinks(content: string): ExtractedLink[] {
  let pages: unknown;
  try {
    const meta: unknown = JSON.parse(content);
    if (!isRecord(meta)) return [];
    pages = meta.pages;
  } catch {
    // validate-docs-structure reports a meta.json that is not valid JSON.
    return [];
  }
  if (!isStringArray(pages)) return [];

  const lines = content.split('\n');
  return pages.flatMap((page) => {
    const href = /\]\((.+)\)$/.exec(page)?.[1];
    if (href === undefined) return [];
    const internal = normalizeInternalLink(href);
    // A sidebar may link to another site; anything else has to be a path on this one.
    if (internal === null && /^https?:\/\//i.test(href)) return [];
    const link = internal ?? href;
    const line =
      lines.findIndex((text) => text.includes(JSON.stringify(page))) + 1;
    return [{ link, line, column: 1 }];
  });
}

/**
 * Strip an optional locale prefix from a URL path.
 * e.g. /en-US/docs/next/intro → /docs/next/intro
 */
export function stripLocale(urlPath: string): string {
  const segments = urlPath.split('/').filter(Boolean);
  if (segments[0] && LOCALE_PATTERN.test(segments[0])) {
    return '/' + segments.slice(1).join('/');
  }
  return urlPath;
}

/**
 * Validate the links of one file: `currentFile` is the page that same-page anchors refer to.
 */
function validateLinks(
  relPath: string,
  links: ExtractedLink[],
  fileIndex: FileIndex,
  versions: ReturnType<typeof docsVersions> | undefined,
  currentFile?: FileInfo
): LinkError[] {
  const errors: LinkError[] = [];
  const source = filePathToUrlPath(relPath).slice('/docs/'.length);
  const sourceRoot =
    versions &&
    [...versions.roots].find(
      (root) => source.startsWith(root + '/') || source === root
    );
  const version = sourceRoot?.split('/').at(-1);

  for (const { link, line, column } of links) {
    // Split into path and fragment
    const hashIdx = link.indexOf('#');
    const pathPart = hashIdx >= 0 ? link.slice(0, hashIdx) : link;
    const fragment = hashIdx >= 0 ? link.slice(hashIdx + 1) : null;

    // Same-page anchor (just #something)
    if (pathPart === '' && fragment !== null) {
      if (fragment === '') continue; // bare # is ok (top of page)
      if (currentFile && !currentFile.headings.has(fragment)) {
        errors.push({
          file: relPath,
          line,
          column,
          link,
          reason: `Anchor "#${fragment}" not found in this file. Available headings: ${
            currentFile.headings.size > 0
              ? [...currentFile.headings].join(', ')
              : '(none)'
          }`,
        });
      }
      continue;
    }

    // Links in the page body are internal by now; a related or sidebar link may be anything.
    if (!pathPart.startsWith('/') || pathPart.startsWith('//')) {
      errors.push({
        file: relPath,
        line,
        column,
        link,
        reason: `"${pathPart}" is not a root-relative path such as /docs/react/quickstart.`,
      });
      continue;
    }
    let targetPath = stripLocale(pathPart);
    const section =
      versions &&
      [...versions.sections].find(
        (s) =>
          targetPath === '/docs/' + s ||
          targetPath.startsWith('/docs/' + s + '/')
      );
    if (versions && section) {
      const prefix = '/docs/' + section;
      const suffix = targetPath.slice(prefix.length);
      const id = suffix.split('/')[1];
      const pinned = id && versions.roots.has(section + '/' + id);
      if (version ? version !== id : pinned) {
        errors.push({
          file: relPath,
          line,
          column,
          link,
          reason: version
            ? `SDK links from ${version} must target the same version.`
            : 'Shared pages must use an unversioned link to the stable version.',
        });
        continue;
      }
      if (pinned) {
        if (suffix === '/' + id + '/llms.txt') continue;
      } else if (!isGeneratedMachineRoute(pathPart)) {
        targetPath = prefix + '/' + versions.stable + suffix;
      }
    }
    if (isGeneratedMachineRoute(pathPart)) continue;
    if (isMachineRouteCandidate(pathPart)) {
      errors.push({
        file: relPath,
        line,
        column,
        link,
        reason: `Broken link: unknown generated machine-readable route "${pathPart}".`,
      });
      continue;
    }
    if (isGeneratedDocPage(pathPart)) continue;

    // Resolve the path
    const target = fileIndex.get(targetPath);
    if (!target) {
      // Check if it's a known non-MDX route (e.g. /pricing, /dashboard)
      // We only validate links that point into our content dirs
      const topSegment = stripLocale(pathPart).split('/').filter(Boolean)[0];
      if (topSegment && CONTENT_DIRS.includes(topSegment)) {
        errors.push({
          file: relPath,
          line,
          column,
          link,
          reason: `Broken link: no file found for "${pathPart}". Check the path and ensure the target file exists.`,
        });
      }
      // Links outside content dirs (e.g. /pricing) are not validated
      continue;
    }

    // Validate fragment if present
    if (fragment && fragment !== '') {
      if (!target.headings.has(fragment)) {
        errors.push({
          file: relPath,
          line,
          column,
          link,
          reason: `Anchor "#${fragment}" not found in ${target.relPath}. Available headings: ${
            target.headings.size > 0
              ? [...target.headings].join(', ')
              : '(none)'
          }`,
        });
      }
    }
  }

  return errors;
}

/** Validates every internal link in the content under `root`, which holds the `docs/` directory. */
export function validateContent(root: string): {
  fileCount: number;
  errors: LinkError[];
} {
  const fileIndex = buildFileIndex(root);
  const docs = join(root, 'docs/en-US');
  const config = join(docs, 'versions.json');
  const metadata = findFiles(docs, (name) => name === 'meta.json');
  const versions = existsSync(config)
    ? docsVersions(
        readFileSync(config, 'utf8'),
        metadata.map((path) =>
          filePathToUrlPath(relative(root, path).split(sep).join('/')).slice(
            '/docs/'.length
          )
        )
      )
    : undefined;
  const errors = [...fileIndex.values()].flatMap((info) => {
    if (info.parseError !== undefined) {
      return [
        {
          file: info.relPath,
          line: 1,
          column: 1,
          link: '',
          reason: `The page is not valid MDX: ${info.parseError}`,
        },
      ];
    }
    const links = extractLinks(readFileSync(info.absPath, 'utf-8'));
    return validateLinks(info.relPath, links, fileIndex, versions, info);
  });

  for (const absPath of metadata) {
    const relPath = relative(root, absPath).split(sep).join('/');
    const links = extractSidebarLinks(readFileSync(absPath, 'utf-8'));
    errors.push(...validateLinks(relPath, links, fileIndex, versions));
  }
  return { fileCount: fileIndex.size, errors };
}

// ─── Main ───────────────────────────────────────────────────────────────────

function main(): void {
  console.log('🔗 Link Validator — Scanning content files...\n');

  const { fileCount, errors: allErrors } = validateContent(CONTENT_ROOT);
  console.log(`   Checked ${fileCount} content files.\n`);

  console.log('');
  if (allErrors.length === 0) {
    console.log('✅ All links are valid!\n');
    process.exit(0);
  } else {
    console.log(
      `❌ Found ${allErrors.length} broken link${allErrors.length === 1 ? '' : 's'}:\n`
    );

    // Group errors by file for readability
    const byFile = new Map<string, LinkError[]>();
    for (const err of allErrors) {
      const existing = byFile.get(err.file) || [];
      existing.push(err);
      byFile.set(err.file, existing);
    }

    for (const [file, errors] of byFile) {
      console.log(`  📄 ${file}`);
      for (const err of errors) {
        console.log(`     Line ${err.line}: ${err.link}`);
        console.log(`     └─ ${err.reason}`);
      }
      console.log('');
    }

    process.exit(1);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
