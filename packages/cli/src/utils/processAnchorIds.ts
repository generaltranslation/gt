import { addExplicitAnchorIds } from './addExplicitAnchorIds.js';
import { getRelative, readFile } from '../fs/findFilepath.js';
import { createFileMapping } from '../formats/files/fileMapping.js';
import type { HeadingIds, Settings } from '../types/index.js';
import * as fs from 'fs';

/**
 * Processes all translated MD/MDX files to add explicit anchor IDs
 * This preserves navigation links when headings are translated
 */
export async function processAnchorIds(
  settings: Settings,
  headingIds: HeadingIds,
  includeFiles?: Set<string>
) {
  if (!settings.files) return;

  const { resolvedPaths, placeholderPaths, transformPaths, transformFormats } =
    settings.files;
  const fileMapping = createFileMapping(
    resolvedPaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
    settings.locales,
    settings.defaultLocale
  );
  const sourceTypeByPath = new Map<string, 'md' | 'mdx'>();
  if (resolvedPaths.md) {
    for (const filePath of resolvedPaths.md) {
      sourceTypeByPath.set(getRelative(filePath), 'md');
    }
  }
  if (resolvedPaths.mdx) {
    for (const filePath of resolvedPaths.mdx) {
      sourceTypeByPath.set(getRelative(filePath), 'mdx');
    }
  }

  // Process each locale's translated files
  const processPromises = Object.entries(fileMapping)
    .filter(([locale]) => locale !== settings.defaultLocale) // Skip default locale
    .map(async ([, filesMap]) => {
      for (const [sourcePath, translatedPath] of Object.entries(filesMap)) {
        const fileType = sourceTypeByPath.get(sourcePath);
        if (
          !fileType ||
          !translatedPath ||
          (includeFiles && !includeFiles.has(translatedPath))
        )
          continue;
        try {
          if (!fs.existsSync(translatedPath)) continue;
          const translated = readFile(translatedPath);
          const result = addExplicitAnchorIds(
            readFile(sourcePath),
            translated,
            headingIds,
            fileType,
            translatedPath
          );
          if (result !== translated)
            fs.writeFileSync(translatedPath, result, 'utf8');
        } catch (error) {
          console.warn(
            `Failed to process IDs for ${translatedPath}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    });

  await Promise.all(processPromises);
}
