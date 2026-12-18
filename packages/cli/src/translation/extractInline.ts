import { planVueExtraction } from '@generaltranslation/vue-extractor/integration';
import type { InlineExtractionOutput } from '@generaltranslation/vue-extractor/project';
import { planSvelteExtraction } from '@generaltranslation/svelte-extractor/integration';
import {
  GT_LIBRARIES_UPSTREAM,
  type GTLibrary,
  type InlineLibrary,
  isPythonLibrary,
  Libraries,
} from '../types/libraries.js';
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
    messageLibraries: GTLibrary[]
  ) => Promise<InlineExtractionOutput>,
  tsconfigPath?: string
): Promise<InlineExtractionOutput> {
  const options = {
    library,
    projectRoot: process.cwd(),
    includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
  };
  const primaryExtractsModuleMessages = !isPythonLibrary(library);
  const svelte = primaryExtractsModuleMessages
    ? planSvelteExtraction({ ...options, filePatterns })
    : undefined;

  // Each plan excludes its own components before the single module scan.
  function extractWithVue(patterns: string[] | undefined) {
    const vue = planVueExtraction({
      ...options,
      filePatterns: patterns,
      conditionNames: parsingOptions.conditionNames,
      vueCompilerOptions: parsingFlags.vueCompilerOptions,
      viteConfigPath: parsingFlags.viteConfigPath,
      tsconfigPath,
      primaryExtractsModuleMessages,
    });
    const libraries = new Set(GT_LIBRARIES_UPSTREAM[library]);
    if (svelte?.handled) libraries.add(Libraries.GT_SVELTE);
    if (vue.handled) libraries.add(Libraries.GT_VUE);
    const scan = (files: string[] | undefined) =>
      extractPrimary(files, [...libraries]);
    return vue.handled ? vue.run({ extractPrimary: scan }) : scan(patterns);
  }

  return svelte?.handled
    ? svelte.run({ extractPrimary: extractWithVue })
    : extractWithVue(filePatterns);
}
