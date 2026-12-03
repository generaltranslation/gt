import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getLocaleHash } from '../core/routing.js';
import { stripSlashes } from '../core/slashes.js';
import type { GTSpliceManifestInput } from '../core/types.js';
import {
  rewriteSsrAssetTags,
  type LocalizeHtmlOptions,
} from '../html/localizeHtml.js';
import { defineManifest } from '../manifest/manifest.js';

export type LocalizeStaticPagesOptions = LocalizeHtmlOptions & {
  distDir: string;
  manifestPath: string;
};

export type LocalizeStaticPagesResult = {
  /** Rewritten pages, relative to `distDir`. */
  pages: string[];
  /** Locales whose pages were left alone, because their chunks do not share one hash. */
  skippedLocales: string[];
};

async function findPages(
  directory: string,
  pages: string[],
  excludedDirs?: ReadonlySet<string>,
  excludedFiles?: ReadonlySet<string>
): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedDirs?.has(file)) continue;
      await findPages(file, pages, excludedDirs, excludedFiles);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      if (excludedFiles?.has(file)) continue;
      pages.push(file);
    }
  }
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Points the prerendered pages under each locale's prefix (`<distDir>/fr/**`
 * `.html`, and `<distDir>/fr.html` from Astro's `build.format: 'file'`) at
 * that locale's chunks. When `liveSwitch` is enabled, also injects the
 * live-switch runtime into default-locale pages with direct slot fetches.
 * Run it before `materializeStatic()`, which deletes the manifest.
 */
export async function localizeStaticPages({
  distDir,
  manifestPath,
  base,
  cspNonce,
  staticSlots = true,
}: LocalizeStaticPagesOptions): Promise<LocalizeStaticPagesResult> {
  const manifest = defineManifest(
    JSON.parse(
      await readFile(path.join(distDir, manifestPath), 'utf8')
    ) as GTSpliceManifestInput
  );
  const htmlOptions: LocalizeHtmlOptions = {
    base,
    cspNonce,
    staticSlots,
    staticDocument: true,
  };
  const result: LocalizeStaticPagesResult = { pages: [], skippedLocales: [] };
  const excludedDirs = new Set<string>([
    path.join(distDir, stripSlashes(manifest.headersPrefix)),
    path.join(distDir, stripSlashes(manifest.chunkPrefix)),
  ]);
  if (manifest.liveSwitch !== null) {
    excludedDirs.add(
      path.join(distDir, stripSlashes(manifest.liveSwitch.slotsPrefix))
    );
  }
  const excludedFiles = new Set<string>();

  const rewritePages = async (pages: string[], locale: string) => {
    for (const page of pages.sort()) {
      const html = await readFile(page, 'utf8');
      const localized = rewriteSsrAssetTags(
        html,
        manifest,
        locale,
        htmlOptions
      );
      if (localized === html) continue;
      await writeFile(page, localized);
      result.pages.push(path.relative(distDir, page).split(path.sep).join('/'));
    }
  };

  for (const locale of manifest.locales) {
    if (locale === manifest.defaultLocale) continue;
    const localeDir = path.join(distDir, locale);
    const localePage = path.join(distDir, `${locale}.html`);
    excludedDirs.add(localeDir);
    excludedFiles.add(localePage);
    const pages: string[] = [];
    if (await isFile(localePage)) pages.push(localePage);
    await findPages(localeDir, pages);
    if (pages.length === 0) continue;
    if (getLocaleHash(manifest, locale) === undefined) {
      result.skippedLocales.push(locale);
      if (manifest.liveSwitch !== null) {
        await rewritePages(pages, manifest.defaultLocale);
      }
      continue;
    }
    await rewritePages(pages, locale);
  }

  if (manifest.liveSwitch !== null) {
    const defaultPages: string[] = [];
    await findPages(distDir, defaultPages, excludedDirs, excludedFiles);
    await rewritePages(defaultPages, manifest.defaultLocale);
  }

  return result;
}
