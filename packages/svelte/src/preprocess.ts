import { transformSvelteSource } from '@generaltranslation/svelte-extractor';
import type { SvelteExtractionError } from '@generaltranslation/svelte-extractor';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { PreprocessorGroup } from 'svelte/compiler';
import { parse } from 'svelte/compiler';
import {
  getCodeFrame,
  getOriginalSource,
  type PreprocessLocation,
} from './preprocess/locations.js';

/**
 * Prepares `<T>` components for translation. Add it last in `preprocess` so
 * it sees the final Svelte markup. When `NODE_ENV` is `development`, as under
 * `vite dev`, each `<T>` also gets its source, so a missing translation can
 * be requested at runtime; builds leave it out.
 *
 * @example
 * ```js
 * // svelte.config.js
 * import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
 * import { gtPreprocess } from 'gt-svelte/preprocess';
 *
 * export default {
 *   preprocess: [vitePreprocess(), gtPreprocess()],
 * };
 * ```
 */
export function gtPreprocess(): PreprocessorGroup {
  return {
    name: 'gt-svelte',
    markup({ content, filename }) {
      const result = transformSvelteSource(content, {
        parse,
        filename,
        // Vite sets NODE_ENV before preprocessing, and inlines the same value
        // into the runtime that decides whether to hot-reload translations.
        includeSource: process.env.NODE_ENV === 'development',
      });
      if (!result) return;
      const [firstError, ...otherErrors] = result.errors;
      if (firstError !== undefined) {
        throw createPreprocessError(
          [firstError, ...otherErrors],
          content,
          filename
        );
      }
      return { code: result.code, map: result.map };
    },
  };
}

/** The fields Vite and Svelte tooling read from Svelte's compiler errors. */
type PreprocessError = Error & {
  filename?: string;
  start: PreprocessLocation;
  end: PreprocessLocation;
  frame: string;
};

/**
 * Reports every problem, located in the file as written even when earlier
 * preprocessors changed it. The error points at the first problem, so Vite
 * shows its code frame.
 */
function createPreprocessError(
  errors: [SvelteExtractionError, ...SvelteExtractionError[]],
  content: string,
  filename: string | undefined
): PreprocessError {
  const original = getOriginalSource(content, filename);
  const message = errors
    .map((error) => {
      const location = original.locate(error.location.offset);
      return createDiagnosticMessage({
        source: 'gt-svelte (preprocess)',
        severity: 'Error',
        whatHappened: error.whatHappened,
        fix: error.fix,
        details: `${filename ?? '<unknown>'}:${location.line}:${location.column + 1}`,
      });
    })
    .join('\n');
  const start = original.locate(errors[0].location.offset);
  return Object.assign(new Error(message), {
    ...(filename !== undefined && { filename }),
    start,
    end: start,
    frame: getCodeFrame(original.source, start),
  });
}
