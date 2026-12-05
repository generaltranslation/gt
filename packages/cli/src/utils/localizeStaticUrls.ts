import * as fs from 'fs';
import * as path from 'path';
import type {
  ResolvedFiles,
  StaticLocalizationSettings,
} from '../types/index.js';
import { createFileMapping } from '../formats/files/fileMapping.js';
import micromatch from 'micromatch';
import { unified } from 'unified';
import remarkMdx from 'remark-mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkStringify from 'remark-stringify';
import { visit } from 'unist-util-visit';
import type { Root, Link, Literal, Image, Definition, Yaml } from 'mdast';
import YAML, { isScalar } from 'yaml';
import type { MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx';
import { escapeHtmlInTextNodes, normalizeCJKCharacters } from 'gt-remark';
import { parse as parseBabel } from '@babel/parser';
import { parseMdxForRoundTrip, restoreAnchorIds } from './mdxAnchorSyntax.js';
import { batchProcess, FILE_IO_CONCURRENCY } from './batchProcess.js';
import { STATIC_ASSET_FILE_TYPES } from '../formats/files/supportedFiles.js';

const { isMatch } = micromatch;

/**
 * URL-bearing JSX attributes that we localize by default. Intentionally limited
 * to link attributes (`href`) — NOT asset attributes like `src`, which usually
 * point at shared, locale-agnostic assets (e.g. `/docs/images/...`) that would
 * 404 if a locale prefix were added. Projects add their own link attributes
 * with `experimentalLocalizeStaticUrls.attributes`.
 */
const DEFAULT_URL_ATTRIBUTES = ['href'];

// Docs routing conventions: page file formats, and the file that serves a
// folder URL (`/a/` -> `a/index.mdx`).
export const PAGE_EXTENSIONS = ['.mdx', '.md'];
export const INDEX_PAGE = 'index';

/**
 * The page file a root-relative docs URL points to, relative to the working
 * directory like file mapping keys: `/a/b#x` -> `a/b.mdx`, `a/b.md`, or
 * `a/b/index.mdx`.
 */
function findPage(url: string): string | undefined {
  const base = url.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return PAGE_EXTENSIONS.flatMap((ext) => [
    `${base}${ext}`,
    path.join(base, `${INDEX_PAGE}${ext}`),
  ]).find((page) => fs.existsSync(page));
}

/**
 * Whether a URL points to a source page with no translation on disk, either at
 * its mapped output path or at the localized URL. URLs with no source page,
 * such as pages generated from an OpenAPI spec, are not missing a translation.
 */
export function translationMissing(
  url: string,
  localizedUrl: string,
  localizedFiles: Record<string, string>
): boolean {
  const sourcePage = findPage(url);
  if (!sourcePage) return false;
  const mappedPage = localizedFiles[sourcePage];
  return !(mappedPage && fs.existsSync(mappedPage)) && !findPage(localizedUrl);
}

/**
 * The localized URL of a static asset configured for translation, `null` when
 * its translation is not on disk, or `undefined` when the URL is not such an
 * asset.
 */
type AssetLocalizer = (url: string) => string | null | undefined;

/** Where a URL was found: a link, or (`asset`) a value only a static asset URL can localize. */
type UrlPosition = 'markdown' | 'href' | 'asset';
type TransformUrl = (url: string, position: UrlPosition) => string | null;

function toRootRelativeUrl(filePath: string): string {
  return '/' + path.relative(process.cwd(), filePath).split(path.sep).join('/');
}

function decodeUrlPath(urlPath: string): string {
  try {
    return urlPath.split('/').map(decodeURIComponent).join('/');
  } catch {
    return urlPath;
  }
}

function percentEncode(char: string): string {
  return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
}

function encodeUrlPath(urlPath: string): string {
  return urlPath
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(/['()]/g, percentEncode)
    )
    .join('/');
}

/**
 * Maps root-relative URLs of static assets configured for translation to the
 * URL of the locale's translated file, wherever the file mapping puts it.
 */
function createAssetLocalizer(
  sourceFiles: ResolvedFiles,
  filesMap: Record<string, string>
): AssetLocalizer | undefined {
  const translatedFiles = new Map<string, string>();
  const translatedUrls = new Set<string>();
  for (const fileType of STATIC_ASSET_FILE_TYPES) {
    for (const source of sourceFiles[fileType] ?? []) {
      const translatedFile =
        filesMap[path.relative(process.cwd(), source)] ?? filesMap[source];
      if (translatedFile) {
        translatedFiles.set(toRootRelativeUrl(source), translatedFile);
        translatedUrls.add(toRootRelativeUrl(translatedFile));
      }
    }
  }
  if (translatedFiles.size === 0) return undefined;

  return (url) => {
    if (!url.startsWith('/')) return undefined;
    const urlPath = url.split(/[?#]/)[0];
    const decodedPath = decodeUrlPath(urlPath);
    const translatedFile = translatedFiles.get(decodedPath);
    if (translatedFile === undefined) {
      // An already localized asset URL is not a page link.
      return translatedUrls.has(decodedPath) ? null : undefined;
    }
    if (!fs.existsSync(translatedFile)) return null;
    const translatedUrl = toRootRelativeUrl(translatedFile);
    if (translatedUrl === decodedPath) return null;
    // Quotes stay encoded so the URL is safe inside any quoted value.
    return (
      (decodedPath === urlPath
        ? translatedUrl.replace(/['"]/g, percentEncode)
        : encodeUrlPath(translatedUrl)) + url.slice(urlPath.length)
    );
  };
}

/**
 * Localizes frontmatter values that are asset URLs, such as `og:image`,
 * replacing only the value's own characters so the YAML keeps its formatting.
 */
function localizeFrontmatterAssetUrls(
  frontmatter: string,
  transformUrl: TransformUrl
): string {
  const doc = YAML.parseDocument(frontmatter, { prettyErrors: false });
  if (doc.errors.length) return frontmatter;

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  YAML.visit(doc, {
    Scalar(key, node) {
      if (key === 'key' || !isScalar(node) || !node.range) return;
      if (typeof node.value !== 'string') return;
      const [start, end] = node.range;
      const raw = frontmatter.slice(start, end);
      if (!raw.includes(node.value)) return;
      const newUrl = transformUrl(node.value, 'asset');
      if (!newUrl) return;
      replacements.push({ start, end, text: raw.replace(node.value, newUrl) });
    },
  });

  let result = frontmatter;
  replacements
    .sort((a, b) => b.start - a.start)
    .forEach(({ start, end, text }) => {
      result = result.slice(0, start) + text + result.slice(end);
    });
  return result;
}

/**
 * Localize URL string literals that live inside an MDX expression's raw source.
 *
 * URLs can be nested arbitrarily deep inside `{...}` expressions — e.g. an
 * `<a href>` buried inside a component prop:
 *   <ParamField type={<span><a href="/docs/x">Error</a></span>} />
 * Such hrefs never appear as mdast nodes (they live in the expression's embedded
 * JS), so the mdast visitors can't reach them. We re-parse the expression source
 * with Babel — positions are local to `source`, which avoids any document-offset
 * mapping — find JSX url-attribute string literals at any depth, and surgically
 * rewrite them in place.
 *
 * `rootStringIsUrl` covers `href={"/docs/x"}`, where the expression itself is a
 * bare string literal that a url-named attribute should treat as a URL.
 *
 * Only static string literals are localized; dynamically-computed URLs
 * (template literals, identifiers, concatenation) are left untouched — a
 * fundamental limit of static localization, not a parser shortcoming.
 *
 * Every other string literal is offered as an `asset`, so an asset URL is
 * localized whichever attribute or data structure holds it.
 */
function localizeUrlsInExpressionSource(
  source: string,
  transformUrl: TransformUrl,
  urlAttributes: string[],
  rootStringIsUrl: boolean = false
): string {
  if (!source.trim()) return source;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parse = (code: string): any =>
    parseBabel(code, {
      sourceType: 'module',
      errorRecovery: true,
      plugins: ['jsx', 'typescript'],
    });

  // Parenthesized, the source parses as an expression, so `{ src: "/a.png" }`
  // is an object and not a block. Sources that are not one expression fall
  // back to parsing as written.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ast: any;
  let offset = 1;
  try {
    ast = parse(`(${source}\n)`);
    if (ast.errors?.length) throw new Error('Not a single expression');
  } catch {
    offset = 0;
    try {
      ast = parse(source);
    } catch {
      // Dynamic / unparseable expression — leave it untouched.
      return source;
    }
  }

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  const visitedLiterals = new Set<number>();
  const jsxAttributeStrings = new Set<unknown>();

  const pushLiteralReplacement = (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    literal: any,
    position: UrlPosition = 'href'
  ) => {
    if (
      !literal ||
      // A bare string at statement position is parsed by Babel as a
      // DirectiveLiteral (cf. "use strict") rather than a StringLiteral.
      (literal.type !== 'StringLiteral' &&
        literal.type !== 'DirectiveLiteral') ||
      typeof literal.value !== 'string' ||
      typeof literal.start !== 'number' ||
      typeof literal.end !== 'number'
    ) {
      return;
    }
    if (visitedLiterals.has(literal.start)) return;
    visitedLiterals.add(literal.start);
    const newUrl = transformUrl(literal.value, position);
    if (!newUrl) return;
    const quote = source[literal.start - offset] === "'" ? "'" : '"';
    // Babel unescapes a StringLiteral's value, but leaves a DirectiveLiteral's
    // and a JSX attribute string's as written.
    const isUnescaped =
      literal.type === 'StringLiteral' && !jsxAttributeStrings.has(literal);
    const text = isUnescaped
      ? newUrl.replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`)
      : newUrl;
    replacements.push({
      start: literal.start - offset,
      end: literal.end - offset,
      text: `${quote}${text}${quote}`,
    });
  };

  // `href={"/docs/x"}`: the entire expression is the URL string.
  if (rootStringIsUrl) {
    const program = ast.program;
    const body = (program?.body ?? []) as Array<{
      type: string;
      expression?: unknown;
    }>;
    if (body.length === 1 && body[0]?.type === 'ExpressionStatement') {
      pushLiteralReplacement(body[0].expression);
    } else if (body.length === 0 && program?.directives?.length === 1) {
      // Babel parses a lone string literal as a directive, not a statement.
      pushLiteralReplacement(program.directives[0]?.value);
    }
  }

  // Walk the AST for JSX url-attributes anywhere in the expression.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const seen = new Set<any>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (seen.has(node)) return;
    seen.add(node);

    if (node.type === 'JSXAttribute' && node.value?.type === 'StringLiteral') {
      jsxAttributeStrings.add(node.value);
    }

    if (
      node.type === 'JSXAttribute' &&
      node.name?.type === 'JSXIdentifier' &&
      isMatch(node.name.name, urlAttributes) &&
      node.value
    ) {
      if (node.value.type === 'StringLiteral') {
        pushLiteralReplacement(node.value);
      } else if (
        node.value.type === 'JSXExpressionContainer' &&
        node.value.expression?.type === 'StringLiteral'
      ) {
        pushLiteralReplacement(node.value.expression);
      }
    }

    pushLiteralReplacement(node, 'asset');

    for (const key in node) {
      if (
        key === 'loc' ||
        key === 'start' ||
        key === 'end' ||
        key === 'range'
      ) {
        continue;
      }
      const child = node[key];
      if (child && typeof child === 'object') walk(child);
    }
  };
  walk(ast.program ?? ast);

  if (replacements.length === 0) return source;

  // Apply end-to-start so earlier offsets remain valid.
  let result = source;
  replacements
    .sort((a, b) => b.start - a.start)
    .forEach(({ start, end, text }) => {
      result = result.slice(0, start) + text + result.slice(end);
    });
  return result;
}

export type StaticUrlSettings = StaticLocalizationSettings;

/**
 * Localizes static urls in content files.
 * Currently only supported for md and mdx files. (/docs/ -> /[locale]/docs/)
 * @param settings - The settings object containing the project configuration.
 * @returns void
 *
 * @TODO This is an experimental feature, and only works in very specific cases. This needs to be improved before
 * it can be enabled by default.
 *
 * Before this becomes a non-experimental feature, we need to:
 * - Support more file types
 * - Support more complex paths
 */
export default async function localizeStaticUrls(
  settings: StaticUrlSettings,
  targetLocales?: string[],
  includeFiles?: Set<string>
) {
  if (
    !settings.files ||
    (Object.keys(settings.files.placeholderPaths).length === 1 &&
      settings.files.placeholderPaths.gt)
  ) {
    return;
  }
  const { resolvedPaths: sourceFiles } = settings.files;
  const localizeOptions = settings.options?.experimentalLocalizeStaticUrls;
  const skipUntranslatedPages =
    typeof localizeOptions === 'object' &&
    localizeOptions.skipUntranslatedPages === true;
  const urlAttributes = [
    ...DEFAULT_URL_ATTRIBUTES,
    ...((typeof localizeOptions === 'object' && localizeOptions.attributes) ||
      []),
  ];

  // Use filtered locales if provided, otherwise use all locales
  const locales = targetLocales || settings.locales;

  const fileMapping = createFileMapping(
    sourceFiles,
    settings.files.placeholderPaths,
    settings.files.transformPaths ?? {},
    settings.files.transformFormats ?? {},
    settings.locales, // Always use all locales for mapping, filter later
    settings.defaultLocale
  );

  // First, process default locale files (from source files)
  // This is needed because they might not be in the fileMapping if they're not being translated
  // Only process default locale if it's in the target locales filter
  if (
    !fileMapping[settings.defaultLocale] &&
    locales.includes(settings.defaultLocale) &&
    !includeFiles // when filtering, skip default-locale pass
  ) {
    const defaultLocaleFiles: string[] = [];

    // Collect all .md and .mdx files from sourceFiles
    if (sourceFiles.md) {
      defaultLocaleFiles.push(...sourceFiles.md);
    }
    if (sourceFiles.mdx) {
      defaultLocaleFiles.push(...sourceFiles.mdx);
    }

    if (defaultLocaleFiles.length > 0) {
      await batchProcess(
        defaultLocaleFiles,
        async (filePath) => {
          // Check if file exists before processing
          if (!fs.existsSync(filePath)) {
            return;
          }
          // Get file content
          const fileContent = await fs.promises.readFile(filePath, 'utf8');
          // Localize the file using default locale
          const result = localizeStaticUrlsForFile(
            fileContent,
            settings.defaultLocale,
            settings.defaultLocale, // Process as default locale
            settings.options?.experimentalHideDefaultLocale || false,
            settings.options?.docsUrlPattern,
            settings.options?.excludeStaticUrls,
            settings.options?.baseDomain,
            undefined,
            urlAttributes
          );
          // Only write the file if there were changes
          if (result.hasChanges) {
            await fs.promises.writeFile(filePath, result.content);
          }
        },
        FILE_IO_CONCURRENCY
      );
    }
  }

  // Then process all other locales from fileMapping, one locale at a time so
  // the concurrency bound covers the whole pass
  const targetMappings = Object.entries(fileMapping).filter(([locale]) =>
    locales.includes(locale)
  );
  for (const [locale, filesMap] of targetMappings) {
    // Get all files that are md or mdx
    const targetFiles = Object.values(filesMap).filter(
      (p) =>
        PAGE_EXTENSIONS.some((ext) => p.endsWith(ext)) &&
        (!includeFiles || includeFiles.has(p))
    );

    const localizeAsset = createAssetLocalizer(sourceFiles, filesMap);

    // Replace the placeholder path with the target path
    await batchProcess(
      targetFiles,
      async (filePath) => {
        // Check if file exists before processing
        if (!fs.existsSync(filePath)) {
          return;
        }
        // Get file content
        const fileContent = await fs.promises.readFile(filePath, 'utf8');
        // Localize the file (handles both URLs and hrefs in single AST pass)
        const result = localizeStaticUrlsForFile(
          fileContent,
          settings.defaultLocale,
          locale,
          settings.options?.experimentalHideDefaultLocale || false,
          settings.options?.docsUrlPattern,
          settings.options?.excludeStaticUrls,
          settings.options?.baseDomain,
          skipUntranslatedPages ? filesMap : undefined,
          urlAttributes,
          localizeAsset
        );
        // Only write the file if there were changes
        if (result.hasChanges) {
          await fs.promises.writeFile(filePath, result.content);
        }
      },
      FILE_IO_CONCURRENCY
    );
  }
}

interface UrlTransformResult {
  content: string;
  hasChanges: boolean;
  transformedUrls: Array<{
    originalPath: string;
    newPath: string;
    type: 'markdown' | 'href' | 'asset';
  }>;
}

/**
 * Determines if a URL should be processed based on pattern matching
 */
function shouldProcessUrl(
  originalUrl: string,
  patternHead: string,
  targetLocale: string,
  defaultLocale: string,
  baseDomain?: string
): boolean {
  // Check fragment-only URLs like "#id-name"
  if (/^\s*#/.test(originalUrl)) {
    return false;
  }

  const patternWithoutSlash = patternHead.replace(/\/$/, '');

  // Handle absolute URLs with baseDomain
  let urlToCheck = originalUrl;
  if (baseDomain && originalUrl.startsWith(baseDomain)) {
    urlToCheck = originalUrl.substring(baseDomain.length);
  }

  if (targetLocale === defaultLocale) {
    // For default locale processing, check if URL contains the pattern
    return urlToCheck.includes(patternWithoutSlash);
  } else {
    // For non-default locales, check if URL starts with pattern
    return urlToCheck.startsWith(patternWithoutSlash);
  }
}

/**
 * Determines if a URL should be processed based on the base domain
 */
function shouldProcessAbsoluteUrl(
  originalUrl: string,
  baseDomain: string
): boolean {
  return originalUrl.startsWith(baseDomain);
}

/**
 * Checks if a URL should be excluded based on exclusion patterns
 */
function isUrlExcluded(
  originalUrl: string,
  exclude: string[],
  defaultLocale: string
): boolean {
  const excludePatterns = exclude.map((p) =>
    p.replace(/\[locale\]/g, defaultLocale)
  );
  return excludePatterns.some((pattern) => isMatch(originalUrl, pattern));
}

/**
 * Main URL transformation function that delegates to specific scenarios
 */
export function transformUrlPath(
  originalUrl: string,
  patternHead: string,
  targetLocale: string,
  defaultLocale: string,
  hideDefaultLocale: boolean
): string | null {
  const originalPathArray = originalUrl
    .split('/')
    .filter((path) => path !== '');
  const patternHeadArray = patternHead.split('/').filter((path) => path !== '');

  // check if the pattern head matches the original path
  if (!checkIfPathMatchesPattern(originalPathArray, patternHeadArray)) {
    return null;
  }

  if (patternHeadArray.length > originalPathArray.length) {
    return null; // Pattern is longer than the URL path
  }

  let result = null;
  if (targetLocale === defaultLocale) {
    if (hideDefaultLocale) {
      // check if default locale is already present
      if (originalPathArray?.[patternHeadArray.length] !== defaultLocale) {
        return null;
      }

      // remove default locale
      const newPathArray = [
        ...originalPathArray.slice(0, patternHeadArray.length),
        ...originalPathArray.slice(patternHeadArray.length + 1),
      ];

      result = newPathArray.join('/');
    } else {
      // check if default locale is already present
      if (originalPathArray?.[patternHeadArray.length] === defaultLocale) {
        return null;
      }

      // insert default locale
      const newPathArray = [
        ...originalPathArray.slice(0, patternHeadArray.length),
        defaultLocale,
        ...originalPathArray.slice(patternHeadArray.length),
      ];

      result = newPathArray.join('/');
    }
  } else if (hideDefaultLocale) {
    // Avoid duplicating target locale if already present
    if (originalPathArray?.[patternHeadArray.length] === targetLocale) {
      return null;
    }
    const newPathArray = [
      ...originalPathArray.slice(0, patternHeadArray.length),
      targetLocale,
      ...originalPathArray.slice(patternHeadArray.length),
    ];

    result = newPathArray.join('/');
  } else {
    // check default locale
    if (originalPathArray?.[patternHeadArray.length] !== defaultLocale) {
      return null;
    }

    // replace default locale with target locale
    const newPathArray = [...originalPathArray];
    newPathArray[patternHeadArray.length] = targetLocale;

    result = newPathArray.join('/');
  }

  // check for leading and trailing slashes
  if (originalUrl.startsWith('/')) {
    result = '/' + result;
  }
  if (originalUrl.endsWith('/')) {
    result = result + '/';
  }

  return result;
}

/**
 * AST-based transformation for MDX files using remark-mdx
 */
function transformMdxUrls(
  mdxContent: string,
  defaultLocale: string,
  targetLocale: string,
  hideDefaultLocale: boolean,
  pattern: string | string[] = '/[locale]',
  exclude: string[] = [],
  baseDomain: string | undefined,
  localizedFiles: Record<string, string> | undefined,
  urlAttributes: string[],
  localizeAsset?: AssetLocalizer
): UrlTransformResult {
  const transformedUrls: UrlTransformResult['transformedUrls'] = [];

  const patternHeads = getPatternHeads(pattern);

  // Quick check: if the file doesn't contain any pattern, skip expensive AST parsing
  if (
    !localizeAsset &&
    !patternHeads.some((patternHead) =>
      mdxContent.includes(patternHead.replace(/\/$/, ''))
    )
  ) {
    return {
      content: mdxContent,
      hasChanges: false,
      transformedUrls: [],
    };
  }

  // Parse the MDX content into an AST
  let processedAst: Root;
  let neutralizedAnchors: boolean;
  try {
    const parsed = parseMdxForRoundTrip(mdxContent);
    processedAst = parsed.ast;
    neutralizedAnchors = parsed.neutralized;
  } catch {
    return {
      content: mdxContent,
      hasChanges: false,
      transformedUrls,
    };
  }

  // Helper function to transform URL based on pattern
  const transformUrl: TransformUrl = (originalUrl, linkType) => {
    // A static asset URL follows the asset's file, not the page URL pattern.
    const assetUrl = localizeAsset?.(originalUrl);
    if (assetUrl !== undefined || linkType === 'asset') {
      if (!assetUrl) return null;
      transformedUrls.push({
        originalPath: originalUrl,
        newPath: assetUrl,
        type: 'asset',
      });
      return assetUrl;
    }
    // For Markdown links [text](path), only process absolute-root paths starting with '/'
    // Relative markdown links should remain relative to the current page and not be localized.
    if (linkType === 'markdown') {
      const isFragment = /^\s*#/.test(originalUrl);
      const isAbsoluteRoot = originalUrl.startsWith('/');
      const looksAbsoluteWithDomain = baseDomain
        ? shouldProcessAbsoluteUrl(originalUrl, baseDomain)
        : false;
      if (!isAbsoluteRoot && !looksAbsoluteWithDomain && !isFragment) {
        return null;
      }
    }
    // Localize with the pattern that matches this URL
    const patternHead = findPatternHead(
      baseDomain && shouldProcessAbsoluteUrl(originalUrl, baseDomain)
        ? originalUrl.substring(baseDomain.length)
        : originalUrl,
      patternHeads
    );
    if (!patternHead) {
      return null;
    }

    // Check if URL should be processed
    if (
      !shouldProcessUrl(
        originalUrl,
        patternHead,
        targetLocale,
        defaultLocale,
        baseDomain
      )
    ) {
      return null;
    }

    // Skip absolute URLs (http://, https://, //, etc.)
    if (baseDomain && shouldProcessAbsoluteUrl(originalUrl, baseDomain)) {
      // Get everything after the base domain
      const afterDomain = originalUrl.substring(baseDomain.length);

      const transformedPath = transformUrlPath(
        afterDomain,
        patternHead,
        targetLocale,
        defaultLocale,
        hideDefaultLocale
      );
      if (!transformedPath) {
        return null;
      }
      if (
        localizedFiles &&
        translationMissing(afterDomain, transformedPath, localizedFiles)
      ) {
        return null;
      }
      transformedUrls.push({
        originalPath: originalUrl,
        newPath: transformedPath,
        type: linkType,
      });
      return transformedPath ? baseDomain + transformedPath : null;
    }

    // Exclude colon-prefixed URLs (http://, https://, //, etc.)
    if (originalUrl.split('?')[0].includes(':')) {
      return null;
    }

    // Transform the URL based on locale and configuration
    const newUrl = transformUrlPath(
      originalUrl,
      patternHead,
      targetLocale,
      defaultLocale,
      hideDefaultLocale
    );

    if (!newUrl) {
      return null;
    }

    // Check exclusions
    if (isUrlExcluded(originalUrl, exclude, defaultLocale)) {
      return null;
    }

    // Links to pages with no translation keep the default locale.
    if (
      localizedFiles &&
      translationMissing(originalUrl, newUrl, localizedFiles)
    ) {
      return null;
    }

    transformedUrls.push({
      originalPath: originalUrl,
      newPath: newUrl,
      type: linkType,
    });
    return newUrl;
  };

  // Visit markdown link nodes: [text](url)
  visit(processedAst, 'link', (node: Link) => {
    if (node.url) {
      const newUrl = transformUrl(node.url, 'markdown');
      if (newUrl) {
        node.url = newUrl;
      }
    }
  });

  if (localizeAsset) {
    // Markdown images and reference definitions: ![alt](url), [ref]: url
    visit(processedAst, ['image', 'definition'], (node) => {
      const assetNode = node as Image | Definition;
      const newUrl = assetNode.url && transformUrl(assetNode.url, 'asset');
      if (newUrl) assetNode.url = newUrl;
    });

    visit(processedAst, 'yaml', (node) => {
      const yamlNode = node as Yaml;
      yamlNode.value = localizeFrontmatterAssetUrls(
        yamlNode.value,
        transformUrl
      );
    });
  }

  // Visit JSX/HTML elements for href attributes: <a href="url"> or <Card href="url">
  visit(processedAst, ['mdxJsxFlowElement', 'mdxJsxTextElement'], (node) => {
    const jsxNode = node as MdxJsxFlowElement | MdxJsxTextElement;
    if (!jsxNode.attributes) return;
    for (const attr of jsxNode.attributes) {
      if (attr.type !== 'mdxJsxAttribute' || !attr.value) continue;

      // Plain string attribute value, e.g. <a href="/docs/x">
      if (typeof attr.value === 'string') {
        const newUrl = transformUrl(
          attr.value,
          isMatch(attr.name, urlAttributes) ? 'href' : 'asset'
        );
        if (newUrl) {
          attr.value = newUrl;
        }
        continue;
      }

      // Expression attribute value. Two shapes are handled:
      //   href={"/docs/x"}                              (url attr, bare string)
      //   type={<span><a href="/docs/x">…</a></span>}  (url attr nested deep
      //                                                  inside a non-url prop)
      // The nested case never surfaces as an mdast node — it lives in the
      // expression's embedded JS — so it's localized via the source-level walk.
      if (
        typeof attr.value === 'object' &&
        attr.value.type === 'mdxJsxAttributeValueExpression' &&
        typeof attr.value.value === 'string'
      ) {
        const newValue = localizeUrlsInExpressionSource(
          attr.value.value,
          transformUrl,
          urlAttributes,
          isMatch(attr.name, urlAttributes)
        );
        if (newValue !== attr.value.value) {
          attr.value.value = newValue;
        }
      }
    }
  });

  // Visit standalone MDX expressions for URLs inside embedded JSX, e.g.
  //   {isBeta && <a href="/docs/x">Beta</a>}
  visit(processedAst, ['mdxFlowExpression', 'mdxTextExpression'], (node) => {
    const exprNode = node as unknown as Literal;
    if (typeof exprNode.value === 'string' && exprNode.value) {
      const newValue = localizeUrlsInExpressionSource(
        exprNode.value,
        transformUrl,
        urlAttributes
      );
      if (newValue !== exprNode.value) {
        exprNode.value = newValue;
      }
    }
  });

  // Visit raw JSX nodes for href attributes in JSX strings
  visit(processedAst, 'jsx', (node: Literal) => {
    if (node.value && typeof node.value === 'string') {
      const jsxContent = node.value;

      // Use regex to find href attributes in the JSX string
      const hrefRegex = /href\s*=\s*["']([^"']+)["']/g;
      let match;
      const replacements: Array<{
        start: number;
        end: number;
        oldHrefAttr: string;
        newHrefAttr: string;
      }> = [];

      // Reset regex lastIndex to avoid issues with global flag
      hrefRegex.lastIndex = 0;

      while ((match = hrefRegex.exec(jsxContent)) !== null) {
        const originalHref = match[1];
        const newUrl = transformUrl(originalHref, 'href');

        if (newUrl) {
          // Store replacement info
          const oldHrefAttr = match[0]; // The full match like 'href="/quickstart"'
          const quote = oldHrefAttr.includes('"') ? '"' : "'";
          const newHrefAttr = `href=${quote}${newUrl}${quote}`;

          replacements.push({
            start: match.index!,
            end: match.index! + oldHrefAttr.length,
            oldHrefAttr,
            newHrefAttr,
          });
        }
      }

      // Apply replacements in reverse order (from end to start) to avoid position shifts
      if (replacements.length > 0) {
        let newJsxContent = jsxContent;
        replacements
          .sort((a, b) => b.start - a.start)
          .forEach(({ start, end, newHrefAttr }) => {
            newJsxContent =
              newJsxContent.slice(0, start) +
              newHrefAttr +
              newJsxContent.slice(end);
          });

        node.value = newJsxContent;
      }
    }
  });

  // Convert the modified AST back to MDX string
  let content: string;
  try {
    const stringifyProcessor = unified()
      .use(remarkFrontmatter, ['yaml', 'toml'])
      .use(remarkMdx)
      .use(normalizeCJKCharacters)
      .use(escapeHtmlInTextNodes)
      .use(remarkStringify, {
        handlers: {
          // Handler to prevent escaping (avoids '&lt;' -> '\&lt;')
          text(node: Literal) {
            return node.value;
          },
        },
      });

    const outTree = stringifyProcessor.runSync(processedAst) as Root;
    content = stringifyProcessor.stringify(outTree);
    if (neutralizedAnchors) {
      content = restoreAnchorIds(content);
    }
  } catch (error) {
    console.warn(
      `Failed to stringify MDX content: ${error instanceof Error ? error.message : String(error)}`
    );
    console.warn(
      'Returning original content unchanged due to stringify error.'
    );
    return {
      content: mdxContent,
      hasChanges: false,
      transformedUrls: [],
    };
  }

  // Handle newline formatting to match original input
  if (content.endsWith('\n') && !mdxContent.endsWith('\n')) {
    content = content.slice(0, -1);
  }

  // Preserve leading newlines from original content
  if (mdxContent.startsWith('\n') && !content.startsWith('\n')) {
    content = '\n' + content;
  }

  return {
    content,
    hasChanges: transformedUrls.length > 0,
    transformedUrls,
  };
}

// AST-based transformation for MDX files using remark
function localizeStaticUrlsForFile(
  file: string,
  defaultLocale: string,
  targetLocale: string,
  hideDefaultLocale: boolean,
  pattern: string | string[] = '/[locale]', // eg /docs/[locale] or /[locale]
  exclude: string[] = [],
  baseDomain: string | undefined,
  localizedFiles: Record<string, string> | undefined,
  urlAttributes: string[],
  localizeAsset?: AssetLocalizer
): UrlTransformResult {
  // Use AST-based transformation for MDX files
  return transformMdxUrls(
    file,
    defaultLocale,
    targetLocale,
    hideDefaultLocale,
    pattern,
    exclude,
    baseDomain || '',
    localizedFiles,
    urlAttributes,
    localizeAsset
  );
}

/**
 * The part of each docsUrlPattern before `[locale]`, with a leading slash,
 * longest first so the most specific pattern matches a URL.
 */
export function getPatternHeads(pattern: string | string[]): string[] {
  return (Array.isArray(pattern) ? pattern : [pattern])
    .map((p) => (p.startsWith('/') ? p : `/${p}`).split('[locale]')[0])
    .sort((a, b) => pathSegments(b).length - pathSegments(a).length);
}

/**
 * The most specific pattern head a URL falls under. URLs are localized with
 * that pattern only, so a URL a longer pattern leaves alone (e.g. one already
 * localized) never falls through to a shorter one.
 */
export function findPatternHead(
  url: string,
  patternHeads: string[]
): string | undefined {
  // Query strings and fragments are not part of the path
  const urlSegments = pathSegments(url.split(/[?#]/)[0]);
  return patternHeads.find((patternHead) =>
    checkIfPathMatchesPattern(urlSegments, pathSegments(patternHead))
  );
}

function pathSegments(url: string): string[] {
  return url.split('/').filter((segment) => segment !== '');
}

function checkIfPathMatchesPattern(
  originalUrlArray: string[],
  patternHeadArray: string[]
): boolean {
  // check if the pattern head matches the original path
  for (let i = 0; i < patternHeadArray.length; i++) {
    if (patternHeadArray[i] !== originalUrlArray?.[i]) {
      return false;
    }
  }

  return true;
}
