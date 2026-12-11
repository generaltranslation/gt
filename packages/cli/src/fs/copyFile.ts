import path from 'node:path';
import fs from 'node:fs';
import type { Settings } from '../types/index.js';
import { logger } from '../console/logger.js';

type CopyFileSettings = Pick<Settings, 'defaultLocale' | 'locales' | 'options'>;

/**
 * Copy a file to target locale without translation
 *
 * This is a naive approach, does not allow for wild cards
 */
export async function copyFile(settings: CopyFileSettings) {
  if (!settings.options?.copyFiles || settings.options.copyFiles.length === 0) {
    return;
  }

  // Construct a map of source paths to target paths
  const copyFiles = settings.options.copyFiles.reduce(
    (paths: Record<string, string[]>, filePathTemplate: string) => {
      const sourcePath = path.join(
        process.cwd(),
        filePathTemplate.replace('[locale]', settings.defaultLocale)
      );
      if (!fs.existsSync(sourcePath)) {
        logger.error(
          `Failed to copy files: File path does not exist: ${sourcePath}`
        );
        return paths;
      }
      paths[sourcePath] = [];
      for (const locale of settings.locales) {
        if (locale === settings.defaultLocale) continue;
        const targetPath = path.join(
          process.cwd(),
          filePathTemplate.replace('[locale]', locale)
        );
        paths[sourcePath].push(targetPath);
      }
      return paths;
    },
    {} as Record<string, string[]>
  );

  // Copy each file to the target locale
  for (const [sourcePath, targetPaths] of Object.entries(copyFiles)) {
    for (const targetPath of targetPaths) {
      // Ensure the target directory exists
      const targetDir = path.dirname(targetPath);
      await fs.promises.mkdir(targetDir, { recursive: true });

      // Copy the file
      await fs.promises.copyFile(sourcePath, targetPath);
    }
  }
}
