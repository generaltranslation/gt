import type { LocaleProperties } from '@generaltranslation/format';
import {
  ResolvedFiles,
  TransformFiles,
  TransformFormats,
} from '../../types/index.js';
import { SUPPORTED_FILE_EXTENSIONS } from '../files/supportedFiles.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import path from 'node:path';
import { getRelative } from '../../fs/findFilepath.js';
import {
  getConfiguredLocaleProperties,
  replaceLocalePlaceholders,
} from '../utils.js';
import { FileMapping } from '../../types/files.js';
import { TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import { replaceFileExtensionForFormat } from './transformFormat.js';
import { localeForFilePath } from './localePath.js';

// A literal can follow a backreference, so even a leading digit must be escaped.
function regexLiteral(value: string) {
  let escaped = '';
  for (let i = 0; i < value.length; i++) {
    escaped += '\\u' + value.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return escaped;
}

function compileMatch(pattern: string, properties: LocaleProperties) {
  const source = pattern.replace(/\{\w+\}/g, (token) => {
    const value = replaceLocalePlaceholders(token, properties);
    return value === token ? token : regexLiteral(value);
  });
  return new RegExp(source, 'g');
}

/**
 * Creates a mapping between source files and their translated counterparts for each locale
 * @param filePaths - Resolved file paths for different file types
 * @param placeholderPaths - Placeholder paths for translated files
 * @param transformPaths - Transform paths for file naming
 * @param transformFormats - Output file format transforms for translated files
 * @param locales - List of locales to create a mapping for
 * @returns A mapping between source files and their translated counterparts for each locale, in the form of relative paths
 */
export function createFileMapping(
  filePaths: ResolvedFiles,
  placeholderPaths: ResolvedFiles,
  transformPaths: TransformFiles,
  transformFormats: TransformFormats,
  targetLocales: string[],
  defaultLocale: string
): FileMapping {
  const fileMapping: FileMapping = {};

  for (const locale of targetLocales) {
    const translatedPaths = resolveLocaleFiles(placeholderPaths, locale);
    const localeMapping: FileMapping[string] = {};

    // Process each file type

    // Start with GTJSON Template files
    if (translatedPaths.gt) {
      const filepath = translatedPaths.gt;
      localeMapping[TEMPLATE_FILE_NAME] = getRelative(filepath);
    }

    for (const typeIndex of SUPPORTED_FILE_EXTENSIONS) {
      if (!filePaths[typeIndex] || !translatedPaths[typeIndex]) continue;

      const sourcePaths = filePaths[typeIndex];
      let translatedFiles = translatedPaths[typeIndex];
      if (!translatedFiles) continue;

      const transformPath = transformPaths[typeIndex];
      const transformFormat = transformFormats?.[typeIndex];

      if (transformPath) {
        // `[locale]` and `{locale}` both name a path here, so both take the
        // spelling `resolveLocaleFiles` uses. Otherwise a configured transform
        // names a file nothing else writes to. The match side takes it too: it
        // runs against a source path already in that spelling.
        const pathLocale = localeForFilePath(typeIndex, locale);
        const targetLocaleProperties = {
          ...getConfiguredLocaleProperties(locale),
          code: pathLocale,
        };
        const defaultLocaleProperties = {
          ...getConfiguredLocaleProperties(defaultLocale),
          code: localeForFilePath(typeIndex, defaultLocale),
        };

        if (typeof transformPath === 'string') {
          translatedFiles = translatedFiles.map((filePath) => {
            const directory = path.dirname(filePath);
            const fileName = path.basename(filePath);
            const [baseName = ''] = fileName.split('.');
            const transformedFileName = transformPath.replace(
              /\*|\[locale\]/g,
              (token) => (token === '*' ? baseName : pathLocale)
            );
            return path.join(directory, transformedFileName);
          });
        } else {
          if (
            !Array.isArray(transformPath) &&
            (!transformPath.replace ||
              typeof transformPath.replace !== 'string')
          )
            continue;
          const transforms = Array.isArray(transformPath)
            ? transformPath
            : [transformPath];
          translatedFiles = translatedFiles.map((filePath) => {
            const relativePath = getRelative(filePath);
            for (const transform of transforms) {
              if (!transform.replace || typeof transform.replace !== 'string')
                continue;
              const replacement = replaceLocalePlaceholders(
                transform.replace,
                targetLocaleProperties
              );
              if (!transform.match || typeof transform.match !== 'string')
                return path.resolve(replacement);

              const match = compileMatch(
                transform.match,
                defaultLocaleProperties
              );
              if (match.test(relativePath))
                return path.resolve(relativePath.replace(match, replacement));
            }
            return filePath;
          });
        }
      }

      for (const [i, sourcePath] of sourcePaths.entries()) {
        const translatedPath = translatedFiles[i];
        if (translatedPath === undefined) continue;
        const sourceFile = getRelative(sourcePath);
        // Format transforms keep the mapped path but rewrite the output suffix.
        const translatedFile = getRelative(
          transformFormat
            ? replaceFileExtensionForFormat(translatedPath, transformFormat)
            : translatedPath
        );
        localeMapping[sourceFile] = translatedFile;
      }
    }

    fileMapping[locale] = localeMapping;
  }

  return fileMapping;
}
