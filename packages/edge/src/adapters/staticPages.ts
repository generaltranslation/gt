import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getLocaleHash } from '../core/routing.js';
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

async function findPages(directory: string, pages: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await findPages(file, pages);
    else if (entry.isFile() && entry.name.endsWith('.html')) pages.push(file);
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
 * that locale's chunks. Run it before `materializeStatic()`,
 * which deletes the manifest.
 */
export async function localizeStaticPages({
  distDir,
  manifestPath,
  base,
}: LocalizeStaticPagesOptions): Promise<LocalizeStaticPagesResult> {
  const manifest = defineManifest(
    JSON.parse(
      await readFile(path.join(distDir, manifestPath), 'utf8')
    ) as GTSpliceManifestInput
  );
  const result: LocalizeStaticPagesResult = { pages: [], skippedLocales: [] };
  for (const locale of manifest.locales) {
    if (locale === manifest.defaultLocale) continue;
    const pages: string[] = [];
    const localePage = path.join(distDir, `${locale}.html`);
    if (await isFile(localePage)) pages.push(localePage);
    await findPages(path.join(distDir, locale), pages);
    if (pages.length === 0) continue;
    if (getLocaleHash(manifest, locale) === undefined) {
      result.skippedLocales.push(locale);
      continue;
    }
    for (const page of pages.sort()) {
      const html = await readFile(page, 'utf8');
      const localized = rewriteSsrAssetTags(html, manifest, locale, { base });
      if (localized === html) continue;
      await writeFile(page, localized);
      result.pages.push(path.relative(distDir, page).split(path.sep).join('/'));
    }
  }
  return result;
}
