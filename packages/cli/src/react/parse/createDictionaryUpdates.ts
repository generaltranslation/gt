import fs from 'node:fs';
import path from 'node:path';
import os from 'os';
import { build, BuildOptions } from 'esbuild-wasm';
import { Updates } from 'generaltranslation';
import { flattenDictionary } from '../utils/flattenDictionary.js';
import { loadJSON } from '../../fs/loadJSON.js';
import { hashSource } from 'generaltranslation/id';
import { getEntryAndMetadata } from '../utils/getEntryAndMetadata.js';
import { logger } from '../../console/logger.js';
import { randomUUID } from 'node:crypto';
import { isValidIcu } from '../jsx/evaluateJsx.js';
import {
  warnInvalidIcuSync,
  warnInvalidMaxCharsSync,
} from '../../console/index.js';
import { exitSync, logErrorAndExit } from '../../console/logging.js';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { Dictionary, DictionaryEntry } from '../../types/data.js';

export async function createDictionaryUpdates(
  dictionaryPath: string,
  errors: string[],
  warnings: string[],
  esbuildConfig: BuildOptions | undefined,
  /** Receives a JSON dictionary that could not be parsed: its entries are missing from the updates. */
  skippedFiles: string[]
): Promise<Updates> {
  let dictionary: Dictionary = {};
  // ---- HANDLE JSON STRING DICTIONARY ----- //

  if (dictionaryPath.endsWith('.json')) {
    const loaded = loadJSON(dictionaryPath);
    if (loaded === null) skippedFiles.push(dictionaryPath);
    dictionary = flattenDictionary((loaded || {}) as Dictionary);
  }

  // ----- HANDLE REACT DICTIONARY ---- //
  else {
    const result = await build({
      ...esbuildConfig,
      entryPoints: [dictionaryPath],
      write: false,
    });

    const [outputFile] = result.outputFiles;
    if (!outputFile) {
      logErrorAndExit(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Error',
          whatHappened: `Bundling ${dictionaryPath} produced no code`,
        })
      );
    }
    const bundledCode = outputFile.text;
    const tempFilePath = path.join(
      os.tmpdir(),
      `bundled-dictionary-${randomUUID()}.js`
    );
    await fs.promises.writeFile(tempFilePath, bundledCode);

    // Load the module using dynamic import
    let dictionaryModule;
    try {
      dictionaryModule = await import(tempFilePath);
    } catch (error) {
      logger.error(`Failed to load the bundled dictionary code: ${error}`);
      exitSync(1);
    } finally {
      // Clean up the temporary file
      await fs.promises.unlink(tempFilePath);
    }
    const unwrappedDictionary = unwrapDictionaryModule(dictionaryModule);
    dictionary = flattenDictionary(unwrappedDictionary as Dictionary);
  }

  // ----- CREATE PARTIAL UPDATES ----- //

  const updates: Updates = [];

  for (const id of Object.keys(dictionary)) {
    const {
      entry,
      metadata: props, // context, etc.
    } = getEntryAndMetadata(dictionary[id] as DictionaryEntry);

    // Validate ICU
    const { isValid, error } = isValidIcu(entry);
    if (!isValid) {
      warnings.push(
        warnInvalidIcuSync(dictionaryPath, entry, error ?? 'Unknown error')
      );
      continue;
    }

    // Validate maxChars
    if (
      props?.$maxChars &&
      (isNaN(props.$maxChars) || !Number.isInteger(props.$maxChars))
    ) {
      errors.push(
        warnInvalidMaxCharsSync(dictionaryPath, String(props.$maxChars), id)
      );
      continue;
    }

    // Map $context to context
    const context = props?.$context;
    const maxChars = props?.$maxChars;
    const metadata: Record<string, unknown> = {
      id,
      filePaths: [path.relative(process.cwd(), dictionaryPath)],
      ...(context && { context }),
      ...(maxChars != null && { maxChars: Math.abs(maxChars) }),
      // This hash isn't actually used by the GT API, just for consistency sake
      hash: hashSource({
        source: entry,
        ...(context && { context }),
        ...(maxChars != null && { maxChars: Math.abs(maxChars) }),
        dataFormat: 'ICU',
      }),
    };
    updates.push({
      dataFormat: 'ICU',
      source: entry,
      metadata,
    });
  }

  return updates;
}

function unwrapDictionaryModule(mod: unknown): Dictionary {
  let current = mod;

  // Keep unwrapping until we get to the actual dictionary
  while (current && typeof current === 'object') {
    const currentObject = current as Record<string, unknown>;
    const keys = Object.keys(currentObject);

    // Check if this looks like a module namespace object (has only module-related keys)
    const isModuleNamespace = keys.every(
      (key) =>
        key === 'default' || key === 'module.exports' || key === '__esModule'
    );

    // Check if this is a module with named exports (has 'dictionary' export)
    // Only check for named exports if it's NOT a pure module namespace
    const hasNamedDictionary =
      !isModuleNamespace &&
      'dictionary' in currentObject &&
      currentObject.dictionary &&
      typeof currentObject.dictionary === 'object' &&
      !Array.isArray(currentObject.dictionary);

    if (hasNamedDictionary) {
      // If there's a named 'dictionary' export, use that
      return currentObject.dictionary as Dictionary;
    } else if (isModuleNamespace) {
      // Try to get the default export
      if ('default' in currentObject) {
        let result = currentObject.default;

        // If the default export is a function (getter), call it
        if (typeof result === 'function') {
          try {
            result = result();
          } catch {
            // If calling fails, break the loop
            break;
          }
        }

        // If we have a valid object, check if we should continue unwrapping
        if (result && typeof result === 'object' && !Array.isArray(result)) {
          const resultKeys = Object.keys(result);
          // Only continue unwrapping if this looks like a getter-based module layer
          // We should NOT continue if this is just a user dictionary with a 'default' property
          const hasGetterProperties = resultKeys.some((key) => {
            try {
              const descriptor = Object.getOwnPropertyDescriptor(result, key);
              return descriptor && typeof descriptor.get === 'function';
            } catch {
              return false;
            }
          });

          if (hasGetterProperties) {
            current = result;
            continue;
          } else {
            // This is the actual dictionary, return it
            return result as Dictionary;
          }
        }
      }

      // Try module.exports as fallback
      if ('module.exports' in currentObject) {
        let result = currentObject['module.exports'];

        if (typeof result === 'function') {
          try {
            result = result();
          } catch {
            // If calling fails, break the loop
            break;
          }
        }

        if (result && typeof result === 'object' && !Array.isArray(result)) {
          const resultKeys = Object.keys(result);
          // Only continue unwrapping if this looks like a getter-based module layer
          // We should NOT continue if this is just a user dictionary with a 'default' property
          const hasGetterProperties = resultKeys.some((key) => {
            try {
              const descriptor = Object.getOwnPropertyDescriptor(result, key);
              return descriptor && typeof descriptor.get === 'function';
            } catch {
              return false;
            }
          });

          if (hasGetterProperties) {
            current = result;
            continue;
          } else {
            // This is the actual dictionary, return it
            return result as Dictionary;
          }
        }
      }

      // If we can't unwrap further, break
      break;
    } else {
      // This appears to be the actual dictionary object, not a module wrapper
      break;
    }
  }

  return (current || {}) as Dictionary;
}
