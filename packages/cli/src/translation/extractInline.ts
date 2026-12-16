import type { OnSourceEntry } from './sourceMetadata.js';
import {
  planVueExtraction,
  type PrimaryInlineExtractor,
} from '@generaltranslation/vue-extractor/integration';
import type { InlineExtractionOutput } from '@generaltranslation/vue-extractor/project';
import { planSvelteExtraction } from '@generaltranslation/svelte-extractor/integration';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { InlineLibrary } from '../types/libraries.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../types/parsing.js';

const missingVueExtractorDiagnostic = createDiagnosticMessage({
  source: 'gt',
  severity: 'Error',
  whatHappened: 'The gt-vue extractor did not claim this project',
  fix: 'Install compatible versions of gt and @generaltranslation/vue-extractor',
});

/**
 * Adds package-owned Vue extraction around the existing inline extractor.
 *
 * Non-Vue projects immediately call the historical extractor with the same
 * arguments. The standalone Vue package owns activation, source partitioning,
 * compiler resolution, extraction, and cross-framework result merging.
 */
export function extractInlineFromProject(
  library: InlineLibrary,
  filePatterns: string[] | undefined,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  extractPrimary: PrimaryInlineExtractor | undefined,
  tsconfigPath: string | undefined,
  onSourceEntry: OnSourceEntry | undefined
): Promise<InlineExtractionOutput> {
  const sveltePlan = planSvelteExtraction({
    library,
    projectRoot: process.cwd(),
    filePatterns,
    includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
    onSourceEntry,
  });
  if (sveltePlan.handled) {
    return sveltePlan.run({ extractPrimary });
  }

  const plan = planVueExtraction({
    library,
    projectRoot: process.cwd(),
    filePatterns,
    includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
    onSourceEntry,
    conditionNames: parsingOptions.conditionNames,
    vueCompilerOptions: parsingFlags.vueCompilerOptions,
    viteConfigPath: parsingFlags.viteConfigPath,
    tsconfigPath,
  });

  if (!plan.handled) {
    if (!extractPrimary) {
      throw new Error(missingVueExtractorDiagnostic);
    }
    return extractPrimary(filePatterns);
  }

  return plan.run({ extractPrimary });
}
