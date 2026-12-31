// oxlint-disable-next-line no-restricted-imports -- a config schema module, which only Node loads
import {
  type BaseIssue,
  type GenericSchema,
  type InferOutput,
  array,
  boolean,
  description,
  examples,
  getDotPath,
  looseObject,
  metadata,
  minLength,
  nullable,
  number,
  optional,
  picklist,
  pipe,
  record,
  regex,
  safeParse,
  strictObject,
  strictTuple,
  string,
  union,
} from 'valibot';
import {
  defaultLocaleMatcher,
  localeMatchers,
} from '@generaltranslation/format/internal';
import { ModelProvider } from '@generaltranslation/api';
import {
  type DiagnosticMessageInput,
  formatDiagnosticErrorDetails,
} from '../logging/diagnostics';

// Defaults are documentation only: a parse-time default would make every
// consumer see the key as set and break precedence between config sources.

const stringArray = array(string());

function optionalDescribed<
  TSchema extends GenericSchema,
  TDescription extends string,
>(schema: TSchema, text: TDescription) {
  return optional(
    pipe(schema, description<InferOutput<TSchema>, TDescription>(text))
  );
}

/** `files.gt.parsingFlags`: options shared by the CLI, compiler, and runtimes. */
export const GTParsingFlagsSchema = pipe(
  looseObject({
    autoderive: optionalDescribed(
      boolean(),
      'Treat interpolated values in <T> as derive() calls'
    ),
    includeSourceCodeContext: optionalDescribed(
      boolean(),
      'Include surrounding source code lines as context for translations'
    ),
    enableAutoJsxInjection: optionalDescribed(
      boolean(),
      'Automatically wrap translatable JSX'
    ),
    devHotReload: optionalDescribed(
      strictObject({ jsx: optional(boolean()) }),
      'Compiler option for development hot reload: { jsx: true } injects runtime translation calls for <T> content'
    ),
    viteConfigPath: optional(
      pipe(
        string(),
        regex(/\S/),
        description('Vite config path relative to the project root')
      )
    ),
    vueCompilerOptions: optionalDescribed(
      strictObject({
        whitespace: optionalDescribed(
          picklist(['condense', 'preserve']),
          'How Vue normalizes whitespace between template children'
        ),
        delimiters: optionalDescribed(
          strictTuple([
            pipe(string(), minLength(1)),
            pipe(string(), minLength(1)),
          ]),
          "Replaces Vue's default {{ and }} interpolation delimiters"
        ),
      }),
      'Hash-affecting Vue template compiler options'
    ),
  }),
  description('Options controlling inline source extraction')
);

/** `files.gt`: generated GT translation files. */
export const GTOutputFileConfigSchema = pipe(
  strictObject({
    output: optional(
      pipe(
        string(),
        description(
          'Output path pattern with [locale] placeholder for saving translations locally'
        ),
        examples(['public/i18n/[locale].json', 'translations/[locale].json'])
      )
    ),
    publish: optionalDescribed(
      boolean(),
      'Publish GT translation files to the CDN'
    ),
    parsingFlags: optional(GTParsingFlagsSchema),
  }),
  description('General Translation files configuration')
);

/** `files`: runtimes read only `files.gt`; the CLI owns the other file types. */
export const GTFilesConfigSchema = pipe(
  looseObject({ gt: optional(GTOutputFileConfigSchema) }),
  description(
    'Configuration for different file types that you want to translate'
  )
);

export const gtLocaleEntries = {
  defaultLocale: pipe(
    string(),
    metadata({
      description:
        'The default locale for your project. This is the locale that your source content is written in and serves as the fallback locale. It is required: no language is assumed.',
      examples: ['en-US', 'fr', 'es'],
    })
  ),
  locales: optional(
    pipe(
      stringArray,
      description(
        'An array of locales for your project. These are the locales that you want to translate your project into.'
      ),
      examples([
        ['fr', 'es', 'de'],
        ['en-US', 'fr-FR', 'es-ES'],
      ])
    )
  ),
  customMapping: optionalDescribed(
    record(
      string(),
      // optional: a mapping typed Partial<LocaleProperties> may hold undefined.
      union([string(), record(string(), optional(string()))])
    ),
    'Custom locale properties by locale code. A string overrides the display name; an object overrides properties, and its code makes the locale an alias, such as { "cn": { "code": "zh" } }'
  ),
};

export const gtRuntimeLocaleEntries = {
  localeMatcher: optional(
    pipe(
      picklist(localeMatchers),
      metadata({
        description:
          'How requested locales are matched to your locales. "best fit" runs RFC 4647 Lookup within each requested language, then accepts a locale of the same language and script. "lookup" is strict RFC 4647 Lookup.',
        default: defaultLocaleMatcher,
      })
    )
  ),
  timeZone: optional(
    pipe(
      string(),
      metadata({
        description:
          "IANA time zone for dates and times formatted without one, such as 'America/New_York'. Defaults to the host's time zone, read once for the process",
        examples: ['America/New_York', 'UTC'],
      })
    )
  ),
};

export const gtEndpointEntries = {
  runtimeUrl: optionalDescribed(
    nullable(string()),
    'Runtime URL for the General Translation service. Set to null or an empty string to disable runtime translation.'
  ),
  cacheUrl: optionalDescribed(
    nullable(string()),
    'URL for cached translations. Set to null to disable.'
  ),
};

export const gtBatchEntries = {
  maxConcurrentRequests: optionalDescribed(
    number(),
    'Maximum number of concurrent translation requests'
  ),
  maxBatchSize: optionalDescribed(
    number(),
    'Maximum translation requests in the same batch'
  ),
  batchInterval: optionalDescribed(
    number(),
    'Interval between batched translation requests, in milliseconds'
  ),
};

export const gtLoaderEntries = {
  loadTranslationsPath: optionalDescribed(
    string(),
    'Path to a custom loadTranslations file'
  ),
  loadDictionaryPath: optionalDescribed(
    string(),
    'Path to a custom loadDictionary file'
  ),
};

/** Each reader accepts the whole file and validates the keys it owns. */
export const GTConfigSchema = looseObject({
  ...gtLocaleEntries,
  ...gtRuntimeLocaleEntries,
  localeRouting: optionalDescribed(
    boolean(),
    'Enable framework-provided locale path routing when supported'
  ),

  projectId: optionalDescribed(
    string(),
    'The project ID for your General Translation project'
  ),
  apiKey: optionalDescribed(
    string(),
    'Use the GT_API_KEY environment variable instead of storing an API key in this file'
  ),
  _versionId: optionalDescribed(
    string(),
    'Internal version identifier for the configuration'
  ),
  _branchId: optionalDescribed(
    string(),
    'Internal branch identifier for the configuration'
  ),

  ...gtEndpointEntries,
  cacheExpiryTime: optionalDescribed(
    number(),
    'How long a server caches translations before loading them again, in milliseconds. In gt-svelte it also applies in the browser.'
  ),
  modelProvider: optionalDescribed(
    picklist(Object.values(ModelProvider)),
    'AI model provider to use for translations'
  ),
  ...gtBatchEntries,
  renderSettings: optionalDescribed(
    strictObject({
      method: picklist(['skeleton', 'replace', 'default']),
      timeout: optional(number()),
    }),
    'How content renders while a translation loads'
  ),
  _disableDevHotReload: optionalDescribed(
    boolean(),
    'Disable development hot reload of translations'
  ),
  _tagIds: optionalDescribed(
    boolean(),
    "Opt-in id-tagging, off by default. When true, each <T>'s translation hash is exposed on the DOM as a data-_gt-hash attribute so tooling (localized replay, in-context QA) can map a rendered node back to its published translation. No effect on gt() string translations; DOM-only (skipped on React Native). This injects markup: a <T> that renders bare text or a fragment has no element to hold the attribute, so its output is wrapped in a layout-neutral display:contents <span>. It is never enabled implicitly."
  ),

  dictionary: optional(
    pipe(
      string(),
      description(
        'Optional string that specifies the relative path to the dictionary file'
      ),
      examples(['./dictionary.json', './src/dictionary.ts'])
    )
  ),
  ...gtLoaderEntries,
  description: optionalDescribed(
    string(),
    'Description of the project or configuration'
  ),
  files: optional(GTFilesConfigSchema),
});

/** Where gt.config.json is looked up from the project root, in order. */
export const gtConfigFilePaths = [
  'gt.config.json',
  '.gt/gt.config.json',
  // Legacy location
  '.locadex/gt.config.json',
] as const;

// Issue values for these keys are secrets and never appear in messages.
const secretConfigKeys = new Set(['apiKey', 'devApiKey']);

type ConfigDiagnosticFields = Pick<
  DiagnosticMessageInput,
  'whatHappened' | 'fix' | 'details'
>;

/** `GTConfigSchema` for a build plugin, which reads the file without needing its default locale. */
const GTConfigSchemaWithoutDefaultLocale = looseObject({
  ...GTConfigSchema.entries,
  defaultLocale: optional(GTConfigSchema.entries.defaultLocale),
});

/** Checks a gt.config.json value against `GTConfigSchema`. */
export function validateGTConfig(
  config: unknown,
  configName: string,
  options: { defaultLocaleOptional: true }
):
  | {
      success: true;
      output: InferOutput<typeof GTConfigSchemaWithoutDefaultLocale>;
    }
  | { success: false; diagnostic: ConfigDiagnosticFields };
export function validateGTConfig(
  config: unknown,
  configName: string
):
  | { success: true; output: InferOutput<typeof GTConfigSchema> }
  | { success: false; diagnostic: ConfigDiagnosticFields };
export function validateGTConfig(
  config: unknown,
  configName: string,
  options?: { defaultLocaleOptional: true }
):
  | {
      success: true;
      output: InferOutput<typeof GTConfigSchemaWithoutDefaultLocale>;
    }
  | { success: false; diagnostic: ConfigDiagnosticFields } {
  const result = safeParse(
    options?.defaultLocaleOptional
      ? GTConfigSchemaWithoutDefaultLocale
      : GTConfigSchema,
    config
  );
  return result.success
    ? { success: true, output: result.output }
    : {
        success: false,
        diagnostic: describeConfigIssues(result.issues, configName),
      };
}

/** Diagnostic fields describing config validation issues. */
export function describeConfigIssues(
  issues: readonly BaseIssue<unknown>[],
  configName: string
): ConfigDiagnosticFields {
  return {
    whatHappened: `${configName} is invalid`,
    fix: 'Correct the listed keys',
    details: issues.flatMap((issue) => describeIssue(issue, getDotPath(issue))),
  };
}

function describeIssue(
  issue: BaseIssue<unknown>,
  path: string | null
): string[] {
  // A union reports its options' issues; those inside an option name the key.
  const nestedIssues = issue.issues?.filter((nested) => nested.path);
  if (nestedIssues?.length) {
    return nestedIssues.flatMap((nested) =>
      describeIssue(
        nested,
        [path, getDotPath(nested)].filter(Boolean).join('.')
      )
    );
  }
  // Valibot words an absent key as an invalid one.
  if (issue.received === 'undefined') return [`${path}: Required, but missing`];
  const revealsSecret =
    issue.message.includes(issue.received) &&
    path?.split('.').some((key) => secretConfigKeys.has(key));
  return [
    `${path ?? '(root)'}: ${revealsSecret ? `expected ${issue.expected}` : issue.message}`,
  ];
}

/** Diagnostic fields for a config file that is not valid JSON. */
export function describeConfigParseError(
  error: unknown,
  configName: string
): ConfigDiagnosticFields {
  return {
    whatHappened: `${configName} could not be read as JSON`,
    fix: 'Fix the file so it contains a valid JSON object',
    details:
      error instanceof SyntaxError
        ? withoutQuotedInput(error.message)
        : formatDiagnosticErrorDetails(error),
  };
}

/**
 * V8 quotes part of the input after the reason, which can hold secrets: drop
 * everything from the first quote, and the separator before it. Not a regex,
 * which backtracks quadratically over long whitespace in the input.
 */
function withoutQuotedInput(message: string): string {
  const quote = message.indexOf('"');
  if (quote === -1) return message;
  let end = quote;
  if (message.slice(0, end).endsWith('...')) end -= 3;
  while (end > 0 && /\s/.test(message[end - 1]!)) end--;
  if (message[end - 1] === ',') end--;
  return message.slice(0, end);
}
