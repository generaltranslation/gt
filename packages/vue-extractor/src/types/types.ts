import type { GTProp, JsxElement, Variable } from '@generaltranslation/format';
import type { MessageTree } from '@generaltranslation/icu';
import type { GTParsingFlags } from 'generaltranslation';

/** A direct Select or Plural source value preserved by the GT wire format. */
export type VueBranchSource = VueJsxChildren;

/** GT element metadata with the complete branch-source wire contract. */
export type VueGTProp = Omit<GTProp, 'b'> & {
  /** Named Select or Plural sources. */
  b?: Record<string, VueBranchSource>;
};

/** A serialized Vue element in a rich translation source. */
export type VueJsxElement = Omit<JsxElement, 'c' | 'd'> & {
  /** Nested serialized children. */
  c?: VueJsxChildren;
  /** Translation metadata attached to this element. */
  d?: VueGTProp;
};

/** One serialized child in a rich Vue translation source. */
export type VueJsxChild = string | VueJsxElement | Variable;

/**
 * The complete rich-source wire format returned by Vue extraction.
 *
 * Boolean and null values can occur at scalar root, element-child, Fragment,
 * Select, and Plural positions. React removes those values from authored child
 * arrays, so arrays retain the narrower {@link VueJsxChild} member type.
 * This Vue-specific export documents those exact recursive wire semantics for
 * consumers without requiring framework-internal casts.
 */
export type VueJsxChildren = VueJsxChild | boolean | null | VueJsxChild[];

/**
 * Version-neutral Vue compiler surface accepted by programmatic extraction.
 *
 * Vue's compiler AST types are nominally incompatible across even patch
 * releases. Keeping the callable members opaque lets an app pass its exact
 * `vue/compiler-sfc` module while runtime validation protects the boundary.
 */
export type VueCompiler = {
  /** Compiles one Vue SFC template. */
  compileTemplate: (...args: never[]) => unknown;
  /** Parses one Vue single-file component. */
  parse: (...args: never[]) => unknown;
  /** Optional exact compiler-dom parser for older Vue 3 releases. */
  parseTemplate?: (...args: never[]) => unknown;
  /** Exact Vue compiler release. */
  version: string;
};

/** Vue template compiler options that can change extracted source hashes. */
export type VueCompilerOptions = NonNullable<
  GTParsingFlags['vueCompilerOptions']
>;

/** Source lines captured around an extracted translation. */
export type VueSourceCode = {
  before: string;
  target: string;
  after: string;
};

/** Metadata attached to an extracted Vue translation. */
export type VueExtractionMetadata = {
  staticId?: string;
  context?: string;
  /** Deprecated custom identifier retained for React catalog compatibility. */
  id?: string;
  /** Maximum translated character count included in the catalog identity. */
  maxChars?: number;
  /** Whether generated translations require human review. */
  requiresReview?: boolean;
  filePaths?: string[];
  /** Stable catalog key. */
  hash?: string;
  sourceCode?: Record<string, VueSourceCode[]>;
};

/** A translation extracted from Vue source code before CLI post-processing. */
export type VueExtractionResult =
  | {
      dataFormat: 'JSX';
      /** Missing when the authored T has no default-slot content. */
      source: VueJsxChildren | undefined;
      metadata: VueExtractionMetadata;
    }
  | {
      dataFormat: 'MESSAGE_TREE';
      source: MessageTree;
      metadata: VueExtractionMetadata & { hash: string };
    };

/** Options that control extraction from one Vue source file. */
export type VueExtractionOptions = {
  /** The host extracts messages from direct named imports in standalone modules. */
  primaryExtractsModuleMessages?: boolean;
  /** Exact compiler used by the consuming Vue application. */
  compiler?: VueCompiler;
  /** Vue compiler options used by the consuming application. */
  compilerOptions?: VueCompilerOptions;
  /** Includes surrounding source lines in result metadata. */
  includeSourceCodeContext?: boolean;
  /** Root used to make metadata file paths relative. Defaults to `process.cwd()`. */
  projectRoot?: string;
  /**
   * Skips standalone script files that have no statically proven gt-vue
   * provenance. Vue single-file components are always parsed.
   *
   * This is useful when a framework dispatcher sends the same JavaScript and
   * TypeScript files to multiple extractors. A permissive, read-only preflight
   * recognizes gt-vue imports through local barrels before the normal parser
   * applies the source file's declared language.
   */
  requireGTProvenance?: boolean;
  /**
   * Resolves a static module specifier to a source file without loading or
   * executing that module. Relative source files and index barrels are
   * resolved automatically; provide this hook for aliases or workspace
   * package exports that use application-specific resolution rules.
   *
   * The hook is consulted first for every specifier, including relative ones,
   * so a project can preserve its compiler's source-over-build precedence.
   *
   * Returning `undefined` leaves the import unresolved. GT-shaped uses fail
   * closed only inside Vue SFCs or standalone files with separate proven
   * gt-vue provenance. The returned path must identify a readable local source
   * file.
   */
  resolveModule?: (specifier: string, importer: string) => string | undefined;
  /** Number of source lines captured before and after a translation. */
  surroundingLineCount?: number;
};

/** Extraction output for one Vue single-file component or script. */
export type VueExtractionOutput = {
  results: VueExtractionResult[];
  errors: string[];
  warnings: string[];
};

/** Options for extracting every gt-vue source owned by one project. */
export type VueProjectExtractionOptions = Pick<
  VueExtractionOptions,
  'primaryExtractsModuleMessages'
> & {
  /** Project root. Defaults to `process.cwd()`. */
  cwd?: string;
  /** Reusable package-owned workspace inspection for this project root. */
  inspection?: VueProjectInspection;
  /** Optional project-root-relative globs that replace framework defaults. */
  filePatterns?: string[];
  /** Includes surrounding source lines in result metadata. */
  includeSourceCodeContext?: boolean;
  /** Package export conditions used by static local-module resolution. */
  conditionNames?: string[];
  /** Explicit hash-affecting Vue compiler options from project configuration. */
  vueCompilerOptions?: VueCompilerOptions;
  /** Explicit Vite config path relative to the project root. */
  viteConfigPath?: string;
  /**
   * Explicit tsconfig.json or jsconfig.json path relative to the project root.
   * When omitted, module resolution discovers the nearest config per importer.
   */
  tsconfigPath?: string;
  /** Number of source lines captured before and after a translation. */
  surroundingLineCount?: number;
};

/** Opaque summary returned by package-owned Vue workspace inspection. */
export type VueProjectInspection = {
  /** Absolute root inspected for Vue-owned source scopes. */
  readonly projectRoot: string;
  /** Whether the root package itself activates the Vue command surface. */
  readonly rootOwnsVue: boolean;
  /** Whether the root or any declared workspace owns Vue source. */
  readonly hasVueScopes: boolean;
};

/** A project result whose stable catalog hash has been calculated. */
export type VueProjectExtractionResult = VueExtractionResult & {
  metadata: VueExtractionMetadata & { hash: string };
};

/** Complete output from atomic project-level Vue extraction. */
export type VueProjectExtractionOutput = {
  updates: VueProjectExtractionResult[];
  errors: string[];
  warnings: string[];
};
