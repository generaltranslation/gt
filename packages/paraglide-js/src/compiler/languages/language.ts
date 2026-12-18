import type { ESTree } from '../analysis/ast.js';
import type { ParsedModule } from '../analysis/module-graph.js';
import type { SourceRange } from '../analysis/types.js';
import { isScript } from '../utils/paths.js';
import { remapProgram, type Mapping } from './mapping.js';

export type ParseLang = 'js' | 'jsx' | 'ts' | 'tsx';

type ParseError = {
  severity: string;
  message: string;
  labels?: ReadonlyArray<{ start: number }>;
};

/**
 * e.g. oxc-parser's `parseSync` with `{ lang, range, astType: "ts" }`. `range`
 * is required for generated code, whose nodes are moved to their source
 * position: `range` keeps where they were parsed.
 */
export type ParseFunction = (
  file: string,
  code: string,
  lang: ParseLang,
  options?: { range: boolean }
) => { program: ESTree.Program; errors: readonly ParseError[] };

/** A class whose fields a template reads undeclared, e.g. Angular's `{{ m.greeting() }}`. */
export type ComponentFields = {
  /** The module that declares the class, relative to this file; "" for this file. */
  specifier: string;
  /** Default: the decorated classes whose `templateUrl` names this file, else all of them. */
  className?: string;
  /**
   * The part of this file that reads the fields, e.g. the class's inline
   * template: a file can hold several. Default: the whole file.
   */
  range?: SourceRange;
};

/**
 * A component file as one JavaScript/TypeScript module, written by the
 * framework's own tooling. Code without a mapping never counts as a usage.
 */
export type GeneratedSource = {
  code: string;
  lang: ParseLang;
  mappings: readonly Mapping[];
  componentFields?: readonly ComponentFields[];
  /** Objects whose members resolve like names of the module, e.g. Vue's `__VLS_ctx.title`. */
  scopeObjects?: readonly string[];
  props?: PropsReads;
  /**
   * How the generated code renders imported components, besides JSX:
   * `new C(argument)` or `C(argument)`, where `C` may be a `const` of the import
   * or a call wrapping it. The props are at `path` in the argument.
   */
  componentInstances?: { via: 'new' | 'call'; path: readonly string[] };
  /**
   * Modules of their own in the file, e.g. an Astro page's client scripts or a
   * page's `<script type="module">` tags: none shares names with another, or
   * with `code`.
   */
  scripts?: readonly GeneratedScript[];
  /** A part that was left out; the rest is analyzed. */
  skipped?: SkippedPart;
};

/** A part of a file whose tool is not installed. */
export type SkippedPart = {
  /** Plural description of the skipped section, for example `'pug templates'`. */
  name: string;
  /** Optional package names required to analyze the skipped section. */
  requires: readonly string[];
};

export type GeneratedScript = Pick<
  GeneratedSource,
  'code' | 'lang' | 'mappings'
>;

/** Where a component reads the props its call sites pass. */
export type PropsReads = {
  /** Functions that return the props: Svelte's `$props`, Vue's `defineProps`. */
  calls?: readonly string[];
  /** Expressions that hold the props: `Astro.props`. */
  members?: readonly string[];
  /** Source offsets of variables that are the props of their name: Svelte 4's `export let`. */
  variables?: readonly number[];
  /** Names the module does not declare are props, as in Vue's templates. */
  undeclared?: boolean;
};

/** What a language can use besides the file itself. */
export type LanguageContext = {
  /** Imports a package installed in the project; undefined if it is not installed. */
  load<T = unknown>(specifier: string): Promise<T | undefined>;
};

export const NO_PACKAGES: LanguageContext = { load: async () => undefined };

/** A non-JavaScript file format, e.g. Vue components. */
export type SourceLanguage = {
  name: string;
  extensions: readonly string[];
  /** Required to claim script extensions, e.g. Angular components in `.ts` files. */
  detect?(source: string, file: string): boolean;
  /** The packages it needs in the project, named when one is missing. */
  requires?: readonly string[];
  /** The packages it uses besides, when the project has them: what it generates depends on them too. */
  uses?: readonly string[];
  /** The package that brings a required one: `@vue/language-core` comes with `vue-tsc`. */
  installedWith?: Readonly<Record<string, string>>;
  /**
   * The file as one module. Returns undefined when the tooling is not installed
   * and throws when it rejects the file; either way the file is skipped.
   */
  generate(
    source: string,
    file: string,
    context: LanguageContext
  ): GeneratedSource | undefined | Promise<GeneratedSource | undefined>;
};

/** Why a file, or a part of it, was not analyzed. */
export type ParseFailure = {
  error: string;
  /** Set, with `missing`, when the language's tools are unavailable. */
  language?: string;
  missing?: readonly string[];
  /** Why an installed tool is unusable. */
  reason?: string;
  /** Set when only a part was left out: "pug templates". */
  part?: string;
};

/** `skipped`: a part of the file that is not in the module. */
export type ParsedSource = { module: ParsedModule; skipped?: ParseFailure };

/** Thrown by a language whose tool is installed but cannot be used; the file is skipped. */
export class UnusableToolError extends Error {
  override name = 'UnusableToolError';
}

export function typescriptWithoutApiError(neededBy: string): UnusableToolError {
  return new UnusableToolError(
    `the project's typescript has no JavaScript API (TypeScript 7), which ${neededBy} needs; it works with typescript 5 or 6`
  );
}

export function isSourceFile(
  file: string,
  languages: readonly SourceLanguage[]
): boolean {
  return (
    isScript(file) ||
    languages.some((language) => extensionOf(file, language) !== undefined)
  );
}

/** @internal Exported for tests. */
export async function parseSource(
  file: string,
  code: string,
  parse: ParseFunction,
  languages: readonly SourceLanguage[],
  context: LanguageContext = NO_PACKAGES
): Promise<ParsedSource | ParseFailure> {
  const generated = await generateSource(file, code, languages, context);
  if (generated && 'error' in generated) return generated;

  return parseSourceSync(file, code, parse, generated);
}

/**
 * Parses a file as `parseSource` does, but with the module a language's
 * tooling generated for it, if any, already generated.
 */
export function parseSourceSync(
  file: string,
  code: string,
  parse: ParseFunction,
  generated?: { language: string; source: GeneratedSource }
): ParsedSource | ParseFailure {
  if (generated) {
    return parseGenerated(
      file,
      code,
      parse,
      generated.language,
      generated.source
    );
  }

  if (isScript(file)) return parseScript(file, code, parse);

  const { program } = parse(file, '', 'js');

  return { module: { code, program } };
}

/** The generated module of `file`, and the language that generated it; undefined for a script. */
export async function generateSource(
  file: string,
  code: string,
  languages: readonly SourceLanguage[],
  context: LanguageContext = NO_PACKAGES
): Promise<
  { language: string; source: GeneratedSource } | ParseFailure | undefined
> {
  const language = languageOf(file, code, languages);
  if (!language) return undefined;

  let generated: GeneratedSource | undefined;

  try {
    generated = await language.generate(code, file, context);
  } catch (error) {
    return generationFailure(language, error);
  }

  if (!generated) return missingToolsFailure(language);

  return { language: language.name, source: generated };
}

/** Whether one of `languages` generates a module for the file: its tooling runs to read it. */
export function hasLanguage(
  file: string,
  code: string,
  languages: readonly SourceLanguage[]
): boolean {
  return languageOf(file, code, languages) !== undefined;
}

function languageOf(
  file: string,
  code: string,
  languages: readonly SourceLanguage[]
): SourceLanguage | undefined {
  return languages.find((language) => {
    if (extensionOf(file, language) === undefined) return false;

    return language.detect ? language.detect(code, file) : !isScript(file);
  });
}

function parseGenerated(
  file: string,
  code: string,
  parse: ParseFunction,
  language: string,
  generated: GeneratedSource
): ParsedSource | ParseFailure {
  const programs: ESTree.Program[] = [];

  for (const script of [generated, ...(generated.scripts ?? [])]) {
    const { program, errors } = parse(file, script.code, script.lang, {
      range: true,
    });

    const error = firstError(errors);
    if (error) {
      return {
        error: `${language} tooling produced unparsable code: ${error.message}`,
      };
    }

    remapProgram(program, script.mappings, script.code.length);
    programs.push(program);
  }

  const module = generatedModule(code, programs, generated);
  if (!generated.skipped) return { module };

  return { module, skipped: skippedPartFailure(language, generated.skipped) };
}

function generationFailure(
  language: SourceLanguage,
  error: unknown
): ParseFailure {
  const message = firstLine((error as Error).message);

  if (error instanceof UnusableToolError) {
    return {
      error: message,
      language: language.name,
      missing: [],
      reason: message,
    };
  }

  return { error: message };
}

function missingToolsFailure(language: SourceLanguage): ParseFailure {
  const missing = language.requires ?? [];

  return {
    error: `${language.name} files need ${missing.join(' and ')} in the project`,
    language: language.name,
    missing,
  };
}

function skippedPartFailure(
  language: string,
  { name, requires }: SkippedPart
): ParseFailure {
  return {
    error: `${name} need ${requires.join(' and ')} in the project`,
    language,
    missing: requires,
    part: name,
  };
}

/** `programs` are the generated code's and then its scripts'. */
function generatedModule(
  code: string,
  [program, ...scriptPrograms]: readonly ESTree.Program[],
  generated: GeneratedSource
): ParsedModule {
  const inFile = { code, generated: true };

  return {
    ...inFile,
    program: program!,
    componentFields: generated.componentFields,
    scopeObjects: generated.scopeObjects,
    props: generated.props,
    componentInstances: generated.componentInstances,
    scripts: scriptPrograms.map((script) => ({ ...inFile, program: script })),
  };
}

function parseScript(
  file: string,
  code: string,
  parse: ParseFunction
): { module: ParsedModule } | ParseFailure {
  const { program, errors } = parse(file, code, scriptLang(file));

  // The parser recovers from syntax errors: a program with errors may be incomplete.
  const error = firstError(errors);
  if (error) return { error: error.message };

  return { module: { code, program } };
}

function scriptLang(file: string): ParseLang {
  if (file.endsWith('.tsx')) return 'tsx';

  // `.js` often contains JSX.
  return /\.[cm]?ts$/.test(file) ? 'ts' : 'jsx';
}

function extensionOf(
  file: string,
  language: SourceLanguage
): string | undefined {
  const isDeclarationFile = /\.d\.[cm]?ts$/.test(file);
  if (isDeclarationFile) return undefined;

  return language.extensions.find((extension) => file.endsWith(extension));
}

function firstError(errors: readonly ParseError[]): ParseError | undefined {
  return errors.find((error) => error.severity === 'Error');
}

function firstLine(text: string): string {
  const lineEnd = text.indexOf('\n');

  return lineEnd === -1 ? text : text.slice(0, lineEnd);
}
