import { planVueExtraction } from '@generaltranslation/vue-extractor/integration';
import type { InlineExtractionOutput } from '@generaltranslation/vue-extractor/project';
import { planSvelteExtraction } from '@generaltranslation/svelte-extractor/integration';
import { isPythonLibrary, type InlineLibrary } from '../types/libraries.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../types/parsing.js';

export function extractInlineFromProject(
  library: InlineLibrary,
  filePatterns: string[] | undefined,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  extractPrimary: (
    patterns: string[] | undefined,
    includesVue?: boolean
  ) => Promise<InlineExtractionOutput>,
  tsconfigPath?: string
): Promise<InlineExtractionOutput> {
  const sveltePlan = planSvelteExtraction({
    library,
    projectRoot: process.cwd(),
    filePatterns,
    includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
  });
  if (sveltePlan.handled) {
    return sveltePlan.run({ extractPrimary });
  }

  const plan = planVueExtraction({
    library,
    projectRoot: process.cwd(),
    filePatterns,
    includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
    conditionNames: parsingOptions.conditionNames,
    vueCompilerOptions: parsingFlags.vueCompilerOptions,
    viteConfigPath: parsingFlags.viteConfigPath,
    tsconfigPath,
    primaryExtractsModuleMessages: !isPythonLibrary(library),
  });

  if (!plan.handled) return extractPrimary(filePatterns);

  return plan.run({
    extractPrimary: (patterns) => extractPrimary(patterns, true),
  });
}
