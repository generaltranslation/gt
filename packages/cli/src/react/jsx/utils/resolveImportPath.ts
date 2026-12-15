import {
  createMatchPath,
  loadConfig,
  type ConfigLoaderResult,
} from 'tsconfig-paths';
import type { ParsingConfigOptions } from '../../../types/parsing.js';
import fs from 'node:fs';
import path from 'node:path';
import resolve from 'resolve';
import { noteCrossFileRead, noteResolution } from './crossFileReads.js';
import enhancedResolve from 'enhanced-resolve';
import type { FileSystem, Resolver } from 'enhanced-resolve';
const { ResolverFactory, CachedInputFileSystem } = enhancedResolve;

const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];
const MAIN_FIELDS = ['module', 'main'];

/** What one run's resolutions share: the tsconfig of each directory and a resolver that reads each path once. */
export type ResolutionMemo = {
  configs: Map<string, ConfigLoaderResult>;
  resolver?: Resolver;
  fileDependencies?: Set<string>;
};

function createResolver(
  parsingOptions: ParsingConfigOptions,
  fileSystem: FileSystem
): Resolver {
  return ResolverFactory.createResolver({
    useSyncFileSystemCalls: true,
    fileSystem,
    extensions: EXTENSIONS,
    // Include 'development' condition to resolve to source files in monorepos
    conditionNames: parsingOptions.conditionNames, // defaults to ['browser', 'module', 'import', 'require', 'default']. See generateSettings.ts for more details
    exportsFields: ['exports'],
    mainFields: MAIN_FIELDS,
  });
}

function resolveExistingPath(
  filePath: string | undefined,
  extensions: string[]
): string | null {
  if (!filePath) {
    return null;
  }

  if (fs.existsSync(filePath)) {
    const stats = fs.statSync(filePath);
    if (stats.isFile()) {
      return filePath;
    }

    if (stats.isDirectory()) {
      for (const ext of extensions) {
        const indexPath = path.join(filePath, `index${ext}`);
        if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
          return indexPath;
        }
      }
      return null;
    }
  }

  for (const ext of extensions) {
    const resolvedWithExt = filePath + ext;
    if (
      fs.existsSync(resolvedWithExt) &&
      fs.statSync(resolvedWithExt).isFile()
    ) {
      return resolvedWithExt;
    }
  }

  return null;
}

/**
 * Resolves import paths to absolute file paths using battle-tested libraries.
 * Handles relative paths, TypeScript paths, and node module resolution.
 *
 * Examples:
 * - './constants' -> '/full/path/to/constants.ts'
 * - '@/components/ui/button' -> '/full/path/to/src/components/ui/button.tsx'
 * - '@shared/utils' -> '/full/path/to/packages/utils/index.ts'
 */
export function resolveImportPath(
  currentFile: string,
  importPath: string,
  parsingOptions: ParsingConfigOptions,
  resolveImportPathCache: Map<string, string | null>
): string | null {
  noteCrossFileRead();
  noteResolution(currentFile, importPath);
  return resolveImportTarget(
    currentFile,
    importPath,
    parsingOptions,
    resolveImportPathCache
  );
}

/** As resolveImportPath(), for a caller that is not extracting a file. */
export function resolveImportTarget(
  currentFile: string,
  importPath: string,
  parsingOptions: ParsingConfigOptions,
  resolveImportPathCache: Map<string, string | null>,
  memo?: ResolutionMemo
): string | null {
  // Check cache first
  const cacheKey = `${currentFile}::${importPath}`;
  if (resolveImportPathCache.has(cacheKey)) {
    return resolveImportPathCache.get(cacheKey)!;
  }

  const basedir = path.dirname(currentFile);
  const extensions = EXTENSIONS;
  const mainFields = MAIN_FIELDS;

  let result: string | null = null;

  // 1. Try tsconfig-paths resolution first (handles TypeScript path mapping)
  let tsConfigResult = memo?.configs.get(basedir);
  if (!tsConfigResult) {
    tsConfigResult = loadConfig(basedir);
    memo?.configs.set(basedir, tsConfigResult);
  }
  if (tsConfigResult.resultType === 'success') {
    const matchPath = createMatchPath(
      tsConfigResult.absoluteBaseUrl,
      tsConfigResult.paths,
      mainFields
    );

    // First try without any extension
    let tsResolved = matchPath(importPath, undefined, undefined, extensions);
    const resolvedTsPath = resolveExistingPath(tsResolved, extensions);
    if (resolvedTsPath) {
      result = resolvedTsPath;
      resolveImportPathCache.set(cacheKey, result);
      return result;
    }

    // Then try with each extension
    const tsResolvedBase = matchPath(importPath);
    for (const ext of extensions) {
      tsResolved = matchPath(importPath + ext);
      const resolvedPathWithExt = resolveExistingPath(tsResolved, extensions);
      if (resolvedPathWithExt) {
        result = resolvedPathWithExt;
        resolveImportPathCache.set(cacheKey, result);
        return result;
      }

      // Also try the resolved path with extension
      if (tsResolvedBase) {
        const resolvedWithExt = resolveExistingPath(
          tsResolvedBase + ext,
          extensions
        );
        if (resolvedWithExt) {
          result = resolvedWithExt;
          resolveImportPathCache.set(cacheKey, result);
          return result;
        }
      }
    }
  }

  // 2. Try enhanced-resolve (handles package.json exports field and modern resolution)
  try {
    const resolver = memo
      ? (memo.resolver ??= createResolver(
          parsingOptions,
          new CachedInputFileSystem(fs, Infinity) as unknown as FileSystem
        ))
      : createResolver(parsingOptions, fs as unknown as FileSystem);

    const resolved = resolver.resolveSync({}, basedir, importPath, {
      fileDependencies: memo?.fileDependencies,
    });
    if (resolved) {
      result = resolved;
      resolveImportPathCache.set(cacheKey, result);
      return result;
    }
  } catch {
    // Fall through to next resolution strategy
  }

  // 3. Fallback to Node.js resolution (handles relative paths and node_modules)
  try {
    result = resolve.sync(importPath, { basedir, extensions });
    resolveImportPathCache.set(cacheKey, result);
    return result;
  } catch {
    // If resolution fails, try to manually replace .js/.jsx with .ts/.tsx for source files
    if (importPath.endsWith('.js')) {
      for (const sourceExtension of ['.ts', '.tsx']) {
        try {
          result = resolve.sync(importPath.replace(/\.js$/, sourceExtension), {
            basedir,
            extensions,
          });
          resolveImportPathCache.set(cacheKey, result);
          return result;
        } catch {
          // Try the next source extension
        }
      }
    } else if (/\.[cm]js$/.test(importPath)) {
      try {
        result = resolve.sync(importPath.replace(/js$/, 'ts'), {
          basedir,
          extensions,
        });
        resolveImportPathCache.set(cacheKey, result);
        return result;
      } catch {
        // Continue to return null
      }
    } else if (importPath.endsWith('.jsx')) {
      const tsxPath = importPath.replace(/\.jsx$/, '.tsx');
      try {
        result = resolve.sync(tsxPath, { basedir, extensions });
        resolveImportPathCache.set(cacheKey, result);
        return result;
      } catch {
        // Continue to return null
      }
    }
    resolveImportPathCache.set(cacheKey, null);
    return null;
  }
}
