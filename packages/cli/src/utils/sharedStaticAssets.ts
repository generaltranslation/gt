import path from 'node:path';
import fs from 'node:fs';
import fg from 'fast-glob';
import { unified } from 'unified';
import {
  alignNativeHeadings,
  parseMdxForRoundTrip,
} from './mdxAnchorSyntax.js';
import remarkMdx from 'remark-mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkStringify from 'remark-stringify';
import { visit } from 'unist-util-visit';
import type { Literal, Root } from 'mdast';
import { escapeHtmlInTextNodes, normalizeCJKCharacters } from 'gt-remark';
import type { HeadingIds, Settings } from '../types/index.js';
import { createFileMapping } from '../formats/files/fileMapping.js';
import { IMAGE_FILE_TYPES } from '../formats/files/supportedFiles.js';
import { TEMPLATE_FILE_NAME } from './constants.js';
import { batchProcess, FILE_IO_CONCURRENCY } from './batchProcess.js';

type MdxAssetNode = {
  type?: string;
  name?: unknown;
  attributes?: unknown;
  url?: unknown;
};

type MdxAttribute = {
  type?: string;
  name?: string;
  value?: unknown;
};

function derivePublicPath(outDir: string, provided?: string): string {
  if (provided) return provided;
  const norm = outDir.replace(/\\/g, '/');
  if (norm.startsWith('public/')) return '/' + norm.slice('public/'.length);
  if (norm.startsWith('static/')) return '/' + norm.slice('static/'.length);
  if (norm.startsWith('/')) return norm; // already absolute URL path
  return '/' + path.basename(norm);
}

function toArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

async function ensureDir(dir: string) {
  await fs.promises.mkdir(dir, { recursive: true });
}

async function moveFile(src: string, dest: string) {
  if (src === dest) return;
  try {
    await ensureDir(path.dirname(dest));
    await fs.promises.rename(src, dest);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    // Fallback to copy+unlink for cross-device or existing files
    if (code === 'EXDEV' || code === 'EEXIST' || code === 'ENOTEMPTY') {
      const data = await fs.promises.readFile(src);
      await ensureDir(path.dirname(dest));
      await fs.promises.writeFile(dest, data);
      try {
        await fs.promises.unlink(src);
      } catch {
        // Ignore cleanup errors for source files that were already moved.
      }
    } else if (code === 'ENOENT') {
      // already moved or missing; ignore
      return;
    } else {
      throw err;
    }
  }
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.promises.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function isDirEmpty(dir: string): Promise<boolean> {
  try {
    const entries = await fs.promises.readdir(dir);
    return entries.length === 0;
  } catch {
    return false;
  }
}

async function removeEmptyDirsUpwards(startDir: string, stopDir: string) {
  let current = path.resolve(startDir);
  const stop = path.resolve(stopDir);
  while (current.startsWith(stop)) {
    if (current === stop) break;
    const exists = await pathExists(current);
    if (!exists) break;
    const empty = await isDirEmpty(current);
    if (!empty) break;
    try {
      await fs.promises.rmdir(current);
    } catch {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function stripQueryAndHash(url: string): { base: string; suffix: string } {
  const match = url.match(/^[^?#]+/);
  const base = match ? match[0] : url;
  const suffix = url.slice(base.length);
  return { base, suffix };
}

function rewriteMdxContent(
  content: string,
  filePath: string,
  pathMap: Map<string, string>,
  format: HeadingIds['format'] | undefined
): { content: string; changed: boolean } {
  let changed = false;

  let ast: Root;
  try {
    ast = parseMdxForRoundTrip(content, format, filePath);
  } catch {
    return { content, changed: false };
  }

  const fileDir = path.dirname(filePath);

  // Helper to resolve and possibly rewrite a URL
  const maybeRewrite = (url: string): string | null => {
    if (
      !url ||
      /^(https?:)?\/\//i.test(url) ||
      url.startsWith('data:') ||
      url.startsWith('#') ||
      url.startsWith('mailto:') ||
      url.startsWith('tel:')
    ) {
      return null;
    }
    const { base, suffix } = stripQueryAndHash(url);
    // Only handle relative paths
    if (base.startsWith('/')) return null;
    const abs = path.resolve(fileDir, base);
    const normAbs = path.normalize(abs);
    const mapped = pathMap.get(normAbs);
    if (mapped) {
      changed = true;
      return mapped + suffix;
    }
    return null;
  };

  visit(ast, (node) => {
    const assetNode = node as MdxAssetNode;
    // Markdown image: ![alt](url)
    if (assetNode.type === 'image' && typeof assetNode.url === 'string') {
      const newUrl = maybeRewrite(assetNode.url);
      if (newUrl) assetNode.url = newUrl;
      return;
    }
    // Markdown link: [text](url) — useful for PDFs and other downloadable assets
    if (assetNode.type === 'link' && typeof assetNode.url === 'string') {
      const newUrl = maybeRewrite(assetNode.url);
      if (newUrl) assetNode.url = newUrl;
      return;
    }
    // MDX <img src="..." />
    if (
      (assetNode.type === 'mdxJsxFlowElement' ||
        assetNode.type === 'mdxJsxTextElement') &&
      Array.isArray(assetNode.attributes)
    ) {
      for (const attr of assetNode.attributes) {
        const attribute = attr as MdxAttribute;
        if (
          attribute.type === 'mdxJsxAttribute' &&
          (attribute.name === 'src' || attribute.name === 'href') &&
          typeof attribute.value === 'string'
        ) {
          const newUrl = maybeRewrite(attribute.value);
          if (newUrl) attribute.value = newUrl;
        }
      }
    }
  });

  try {
    const s = unified()
      .use(remarkFrontmatter, ['yaml', 'toml'])
      .use(remarkMdx)
      .use(normalizeCJKCharacters)
      .use(escapeHtmlInTextNodes)
      .use(remarkStringify, {
        handlers: {
          text(node: Literal) {
            return node.value;
          },
        },
      });
    const outTree = s.runSync(ast) as Root;
    let out = alignNativeHeadings(s.stringify(outTree), format);
    // Preserve trailing/leading newlines similar to localizeStaticUrls
    if (out.endsWith('\n') && !content.endsWith('\n')) out = out.slice(0, -1);
    if (content.startsWith('\n') && !out.startsWith('\n')) out = '\n' + out;
    return { content: out, changed };
  } catch {
    return { content, changed: false };
  }
}

/** An image configured for translation has its own file per locale, so neither its source nor those files are shared. */
function translatedImagePaths(settings: Settings, cwd: string): Set<string> {
  const paths = new Set<string>();
  const files = settings.files;
  const sources = IMAGE_FILE_TYPES.flatMap(
    (fileType) => files?.resolvedPaths?.[fileType] ?? []
  );
  if (!files || sources.length === 0) return paths;

  for (const source of sources) paths.add(path.normalize(source));

  const targetLocales = (settings.locales ?? []).filter(
    (locale) => locale !== settings.defaultLocale
  );
  const fileMapping = createFileMapping(
    files.resolvedPaths,
    files.placeholderPaths,
    files.transformPaths,
    files.transformFormats,
    targetLocales,
    settings.defaultLocale
  );
  const sourceNames = new Set(
    sources.map((source) => path.relative(cwd, source))
  );
  for (const locale of targetLocales) {
    for (const [sourceName, targetName] of Object.entries(
      fileMapping?.[locale] ?? {}
    )) {
      if (sourceNames.has(sourceName)) {
        paths.add(path.normalize(path.resolve(cwd, targetName)));
      }
    }
  }
  return paths;
}

function resolveAssetPaths(
  include: string[],
  cwd: string,
  translated: Set<string>
): Set<string> {
  const assetPaths = new Set<string>();
  for (let pattern of include) {
    if (pattern.startsWith('/')) pattern = pattern.slice(1);
    const matches = fg.sync(path.resolve(cwd, pattern), { absolute: true });
    for (const m of matches) {
      const assetPath = path.normalize(m);
      if (!translated.has(assetPath)) assetPaths.add(assetPath);
    }
  }
  return assetPaths;
}

// Case-insensitive filesystems give one file several spellings, and Windows file IDs overflow a number.
async function isSameFileAsAny(
  file: string,
  others: Set<string>
): Promise<boolean> {
  const { dev, ino } = await fs.promises.stat(file, { bigint: true });
  for (const other of others) {
    const stat = await fs.promises
      .stat(other, { bigint: true })
      .catch(() => undefined);
    if (stat && stat.ino === ino && stat.dev === dev) return true;
  }
  return false;
}

export async function mirrorAssetsToLocales(settings: Settings) {
  const cfg = settings.sharedStaticAssets;
  if (!cfg?.mirrorToLocales) return;
  if (!settings.files) return;

  const cwd = process.cwd();
  const include = toArray(cfg.include);
  if (include.length === 0) return;

  // Downloaded translations of images are not ours to overwrite with a shared copy
  const translated = translatedImagePaths(settings, cwd);
  const assetPaths = resolveAssetPaths(include, cwd, translated);
  if (assetPaths.size === 0) return;

  const { resolvedPaths, placeholderPaths, transformPaths, transformFormats } =
    settings.files;
  const targetLocales = settings.locales.filter(
    (l) => l !== settings.defaultLocale
  );
  if (targetLocales.length === 0) return;

  const fileMapping = createFileMapping(
    resolvedPaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
    targetLocales,
    settings.defaultLocale
  );

  for (const locale of targetLocales) {
    const filesMap = fileMapping[locale];
    if (!filesMap) continue;

    // Extract unique (sourceDir, targetDir) pairs from the file mapping
    const dirPairs = new Map<string, string>();
    for (const [sourcePath, targetPath] of Object.entries(filesMap)) {
      if (sourcePath === TEMPLATE_FILE_NAME) continue;
      const sourceDir = path.dirname(path.resolve(cwd, sourcePath));
      const targetDir = path.dirname(path.resolve(cwd, targetPath));
      if (sourceDir !== targetDir) {
        dirPairs.set(sourceDir, targetDir);
      }
    }

    if (dirPairs.size === 0) continue;

    // Derive ancestor directory pairs by walking up from each known pair.
    // e.g. if docs/guide → ja/docs/guide, infer docs → ja/docs.
    // Stop at cwd or when an existing pair conflicts.
    const ancestorPairs = new Map<string, string>();
    for (const [sourceDir, targetDir] of dirPairs) {
      let s = path.dirname(sourceDir);
      let t = path.dirname(targetDir);
      while (s.startsWith(cwd) && s !== cwd) {
        const existing = dirPairs.get(s) ?? ancestorPairs.get(s);
        if (existing !== undefined) {
          if (existing !== t) break; // conflict — different transforms
        } else {
          ancestorPairs.set(s, t);
        }
        s = path.dirname(s);
        t = path.dirname(t);
      }
    }
    for (const [s, t] of ancestorPairs) {
      dirPairs.set(s, t);
    }

    // Sort source dirs by length descending so longest prefix matches first
    const sortedPairs = [...dirPairs.entries()].sort(
      (a, b) => b[0].length - a[0].length
    );

    for (const assetAbs of assetPaths) {
      // Find the directory pair whose sourceDir is the longest prefix of the asset
      let bestSource: string | undefined;
      let bestTarget: string | undefined;
      for (const [sourceDir, targetDir] of sortedPairs) {
        if (
          assetAbs.startsWith(sourceDir + path.sep) ||
          assetAbs.startsWith(sourceDir + '/')
        ) {
          bestSource = sourceDir;
          bestTarget = targetDir;
          break;
        }
      }
      if (!bestSource || !bestTarget) continue;

      const relFromSource = path.relative(bestSource, assetAbs);
      const targetAsset = path.resolve(bestTarget, relFromSource);
      if (translated.has(path.normalize(targetAsset))) continue;

      // Skip if target already exists with same size
      try {
        const [srcStat, dstStat] = await Promise.all([
          fs.promises.stat(assetAbs),
          fs.promises.stat(targetAsset),
        ]);
        if (dstStat.isFile() && srcStat.size === dstStat.size) continue;
        if (await isSameFileAsAny(targetAsset, translated)) continue;
      } catch {
        // target doesn't exist, proceed with copy
      }

      await ensureDir(path.dirname(targetAsset));
      await fs.promises.copyFile(assetAbs, targetAsset);
    }
  }
}

/**
 * If you specify in config you have blob patterns pointing to assets (jpg, png, etc.)
 * Moves static assets into a specified directory and goes thru src files and updates refrence to static assets
 * @param settings
 * @returns
 */
export async function processSharedStaticAssets(settings: Settings) {
  const cfg = settings.sharedStaticAssets;
  if (!cfg) return;

  // mirrorToLocales is handled separately after translations are downloaded
  if (cfg.mirrorToLocales) return;

  const cwd = process.cwd();
  const include = toArray(cfg.include);
  if (include.length === 0) return;

  // Resolve assets
  const assetPaths = resolveAssetPaths(
    include,
    cwd,
    translatedImagePaths(settings, cwd)
  );
  if (assetPaths.size === 0) return;

  if (!cfg.outDir) return;

  const outDirInput = cfg.outDir.startsWith('/')
    ? cfg.outDir.slice(1)
    : cfg.outDir;
  const outDirAbs = path.resolve(cwd, outDirInput);
  const publicPath = derivePublicPath(outDirInput, cfg.publicPath);

  // Map original absolute path -> public URL
  const originalToPublic = new Map<string, string>();
  for (const abs of assetPaths) {
    const relFromRoot = path.relative(cwd, abs).replace(/\\/g, '/');
    const publicUrl =
      (publicPath.endsWith('/') ? publicPath.slice(0, -1) : publicPath) +
      '/' +
      relFromRoot;
    originalToPublic.set(path.normalize(abs), publicUrl);
  }

  // Move assets to outDir, preserving relative structure
  for (const abs of assetPaths) {
    const relFromRoot = path.relative(cwd, abs);
    const destAbs = path.resolve(outDirAbs, relFromRoot);
    // Skip if already in destination
    if (path.normalize(abs) === path.normalize(destAbs)) continue;
    // If destination exists, assume already moved
    try {
      const st = await fs.promises.stat(destAbs).catch(() => null);
      if (st && st.isFile()) {
        // Remove source if it still exists
        await fs.promises.unlink(abs).catch(() => {
          // Ignore missing source files.
        });
        await removeEmptyDirsUpwards(path.dirname(abs), cwd);
        continue;
      }
    } catch {
      // If stat/removal fails, fall through to the normal move path.
    }
    await moveFile(abs, destAbs);
    await removeEmptyDirsUpwards(path.dirname(abs), cwd);
  }

  // Rewrite references in default-locale files we send for translation
  const resolved = settings.files?.resolvedPaths || {};
  const mdFiles = [...(resolved.mdx || []), ...(resolved.md || [])];

  await batchProcess(
    mdFiles,
    async (filePath) => {
      // only rewrite existing files
      const exists = await fs.promises
        .stat(filePath)
        .then(() => true)
        .catch(() => false);
      if (!exists) return;
      const orig = await fs.promises.readFile(filePath, 'utf8');
      const { content: out, changed } = rewriteMdxContent(
        orig,
        filePath,
        originalToPublic,
        settings.options?.headingIds?.format
      );
      if (changed) {
        await fs.promises.writeFile(filePath, out, 'utf8');
      }
    },
    FILE_IO_CONCURRENCY
  );
}
