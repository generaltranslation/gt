import {
  text,
  select,
  confirm,
  isCancel,
  cancel,
  multiselect,
  autocomplete,
  autocompleteMultiselect,
} from '@clack/prompts';
import type { Option } from '@clack/prompts';
import chalk from 'chalk';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getCLIVersion } from '../utils/packageJson.js';
import { logger } from './logger.js';
import { globeBanner } from './globe/banner.js';
import { getGlobeFrames } from './globe/frames.js';
import { decideBanner } from './globe/motion.js';
import { paintFrame } from './globe/paint.js';
import { TEMPLATE_FILE_NAME } from '../utils/constants.js';
import type { CustomMapping } from '@generaltranslation/format';
import type { FileToUpload } from 'generaltranslation';
import type { FileMapping } from '../types/files.js';
import { parseTypedLocale } from './promptParsing.js';
import { getFilteredLocaleOptions } from './localeOptions.js';
import {
  getInlineElementsLabel,
  type InlineLibrary,
} from '../types/libraries.js';

function exitIfCancelled<T>(
  result: T | symbol,
  message = 'Operation cancelled'
): T {
  if (isCancel(result)) {
    cancel(message);
    return exitSync(0);
  }
  return result as T;
}

/**
 * Strip ANSI escape codes from a string (e.g., chalk color codes)
 */
export function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex, no-useless-escape
  return str.replace(/\x1B\[[0-9;]*m/g, '');
}

let lastExitError: string | undefined;

/** The message of the last logErrorAndExit call, for exit-time reporting. */
export function getLastExitError(): string | undefined {
  return lastExitError;
}

export function logErrorAndExit(message: string): never {
  lastExitError = message;
  logger.error(message);
  return exitSync(1);
}

export function exitSync(code: number): never {
  // Flush logs before exit
  logger.flush();
  process.exit(code);
}

// --no-animation, applied by the root command before any action runs.
let bannerAnimation = true;

export function setBannerAnimation(enabled: boolean): void {
  bannerAnimation = enabled;
}

// GT specific logging
export function displayHeader(introString?: string) {
  // The banner is pure chatter and writes to console directly, bypassing the
  // logger, so gate it here to honor --quiet and to keep json/agent output
  // free of decoration. startCommand stays outside the gate: it is
  // quiet-aware itself and must still run so the file log gets its [START]
  // marker.
  if (!logger.isQuiet() && logger.getLogFormat() === 'default') {
    const stream = process.stdout;
    const banner = decideBanner({ stream, animationFlag: bannerAnimation });
    if (banner.mode === 'animate' && globeBanner.start({ stream })) {
      // The header and intro print once the globe lands.
      globeBanner.defer(() => {
        displayInitializingText();
        if (introString) logger.startCommand(introString);
      });
      return;
    }
    if (banner.mode === 'static') displayStaticGlobe();
    displayInitializingText();
  }

  if (introString) {
    logger.startCommand(introString);
  }
}

// The animation's landing frame, for terminals that don't animate.
function displayStaticGlobe() {
  const { rest, columns } = getGlobeFrames();
  // chalk does not read NO_COLOR, so honor it here.
  const color = chalk.level > 0 && !process.env.NO_COLOR;
  process.stdout.write(`\n${paintFrame(rest, columns, color).join('\n')}\n`);
}

function displayInitializingText() {
  const version = getCLIVersion();
  process.stdout.write(
    `\n${chalk.bold.blue('General Translation, Inc.')}
${chalk.dim('https://generaltranslation.com/docs')}
${chalk.dim(`CLI Version: ${version}\n`)}\n`
  );
}

export function displayProjectId(projectId: string) {
  logger.message(
    chalk.dim(`Project ID: ${chalk.bold(projectId)}`),
    chalk.cyan('~')
  );
}

export function displayResolvedPaths(resolvedPaths: [string, string][]) {
  const paths = resolvedPaths.map(([key, resolvedPath]) => {
    return chalk.dim(`'${chalk.white(key)}' → '${chalk.green(resolvedPath)}'`);
  });
  logger.step(`Resolved path aliases:\n${paths.join('\n')}`);
}

export function displayCreatedConfigFile(configFilepath: string) {
  logger.step(`Created config file ${chalk.cyan(configFilepath)}`);
}

export function displayUpdatedConfigFile(configFilepath: string) {
  logger.success(`Updated config file ${chalk.cyan(configFilepath)}`);
}

// Input prompts
export async function promptText({
  message,
  defaultValue,
  validate,
}: {
  message: string;
  defaultValue?: string;
  validate?: (value: string) => boolean | string;
}) {
  await globeBanner.settle();
  const result = await text({
    message,
    placeholder: defaultValue,
    defaultValue,
    validate: validate
      ? (value) => {
          // Clack applies defaultValue after validation; check what Enter returns.
          const validation = validate(value || defaultValue || '');
          return validation === true ? undefined : validation.toString();
        }
      : undefined,
  });
  return exitIfCancelled(result);
}

type LocalePromptContext = {
  userInput: string;
  selectedValues: string[];
  focusedValue?: string;
};

/**
 * Clack keeps the focused option while it still matches a new search, so
 * typing `fr` could leave `af` (Afrikaans) focused. Refocus the top-ranked
 * option whenever the search changes.
 */
function searchableLocaleOptions(
  getOptions: (query: string, selected: string[]) => Option<string>[]
) {
  let lastQuery = '';
  return function (this: LocalePromptContext) {
    const query = this.userInput ?? '';
    if (query !== lastQuery) {
      lastQuery = query;
      this.focusedValue = undefined;
    }
    return getOptions(query, this.selectedValues ?? []);
  };
}

/**
 * Searchable locale options: supported locales ranked by the query, the
 * configured customMapping aliases, and any other valid locale typed or
 * already selected, so aliases and custom tags stay selectable.
 */
export function getLocalePromptOptions(
  query: string,
  selected: string[] = [],
  customMapping?: CustomMapping
): Option<string>[] {
  const normalizedQuery = query.trim().toLowerCase();
  const supported = getFilteredLocaleOptions(query).map((option) => ({
    value: option.code,
    label: option.label,
  }));
  const known = new Set(supported.map((option) => option.value));
  const aliases = Object.keys(customMapping ?? {})
    .filter((alias) => alias.toLowerCase().includes(normalizedQuery))
    .map((alias) => ({ value: alias, label: alias, hint: 'custom mapping' }));
  const typed = parseTypedLocale(query, customMapping);
  const extras = [...selected, ...(typed ? [typed] : [])]
    .filter(
      (locale) =>
        !known.has(locale) && !aliases.some((alias) => alias.value === locale)
    )
    .map((locale) => ({ value: locale, label: locale }));
  return [
    ...new Map(
      [...aliases, ...extras, ...supported].map((option) => [
        option.value,
        option,
      ])
    ).values(),
  ].sort(
    (a, b) =>
      Number(b.value.toLowerCase() === normalizedQuery) -
      Number(a.value.toLowerCase() === normalizedQuery)
  );
}

// Body-only: Clack shows it inline under the prompt.
const noLocaleSelectedError = createDiagnosticMessage({
  whatHappened: 'No locale matches the search',
  fix: 'Change the search and select a locale from the list',
});

export async function promptLocale({
  message,
  defaultValue,
  customMapping,
}: {
  message: string;
  defaultValue?: string;
  customMapping?: CustomMapping;
}) {
  await globeBanner.settle();
  const result = await autocomplete<string>({
    message,
    placeholder: 'Type to search locales',
    initialValue: defaultValue,
    // With no default, nothing is listed until something is typed, so Enter on an untouched prompt takes no locale.
    options: searchableLocaleOptions((query) =>
      defaultValue || query.trim()
        ? getLocalePromptOptions(query, [], customMapping)
        : []
    ),
    // Enter with no matching option submits nothing; keep asking.
    validate: (value) => (value ? undefined : noLocaleSelectedError),
  });
  return exitIfCancelled(result);
}

export async function promptLocaleList({
  message,
  defaultValue,
  required = true,
  customMapping,
}: {
  message: string;
  defaultValue?: string[];
  required?: boolean;
  customMapping?: CustomMapping;
}) {
  await globeBanner.settle();
  const result = await autocompleteMultiselect<string>({
    message,
    placeholder: 'Type to search, Tab or Space to select',
    initialValues: defaultValue,
    required,
    // Clack only preselects defaults present in the first options list, so
    // keep custom default tags listed even before they are selected.
    options: searchableLocaleOptions((query, selected) =>
      getLocalePromptOptions(
        query,
        [...(defaultValue ?? []), ...selected],
        customMapping
      )
    ),
  });
  return exitIfCancelled(result);
}

export async function promptGlobPatterns(options: {
  label: string;
  message: string;
  defaultValue?: string;
  validate?: (value: string) => boolean | string;
}) {
  return promptText(options);
}

export async function promptSelect<T>({
  message,
  options,
  defaultValue,
}: {
  message: string;
  options: Array<{ value: T; label: string; hint?: string }>;
  defaultValue?: T;
}) {
  await globeBanner.settle();
  const result = await select({
    message,
    options: options as Option<T>[],
    initialValue: defaultValue,
  });
  return exitIfCancelled(result);
}

export async function promptMultiSelect<T extends string>({
  message,
  options,
  required = true,
}: {
  message: string;
  options: Array<{ value: T; label: string; hint?: string }>;
  required?: boolean;
}) {
  await globeBanner.settle();
  const result = await multiselect({
    message,
    options: options as Option<T>[],
    required,
  });
  return exitIfCancelled(result);
}

export async function promptConfirm({
  message,
  defaultValue = true,
  cancelMessage = 'Operation cancelled',
}: {
  message: string;
  defaultValue?: boolean;
  cancelMessage?: string;
}) {
  await globeBanner.settle();
  const result = await confirm({
    message,
    initialValue: defaultValue,
  });
  return exitIfCancelled(result, cancelMessage);
}

// Warning display functions
export function warnVariableProp(
  file: string,
  attrName: string,
  value: string
) {
  logger.warn(
    `Found ${chalk.green('<T>')} component in ${chalk.cyan(file)} with variable ${attrName}: "${chalk.white(value)}". ` +
      `Change "${attrName}" to ensure this content is translated.`
  );
}

export function warnNoId(file: string) {
  logger.warn(
    `Found ${chalk.green('<T>')} component in ${chalk.cyan(file)} with no id. ` +
      chalk.white('Add an id to ensure the content is translated.')
  );
}

export function warnHasUnwrappedExpression(
  file: string,
  id: string,
  unwrappedExpressions: string[]
) {
  logger.warn(
    `${chalk.green('<T>')} with id "${id}" in ${chalk.cyan(file)} has children: ${unwrappedExpressions.join(', ')} that could change at runtime. ` +
      chalk.white('Use a variable component like ') +
      chalk.green('<Var>') +
      chalk.white(' (') +
      chalk.blue('https://generaltranslation.com/docs') +
      chalk.white(') to translate this properly.')
  );
}

export function warnTemplateLiteral(file: string, value: string) {
  logger.warn(
    `Found template literal with quasis (${value}) in ${chalk.cyan(file)}. ` +
      chalk.white(
        'Change the template literal to a string to ensure this content is translated.'
      )
  );
}

export function warnTernary(file: string) {
  logger.warn(
    `Found ternary expression in ${chalk.cyan(file)}. ` +
      chalk.white('A Select component may be more appropriate here.')
  );
}

/**
 * Helper: Log all collected files
 */
export function logCollectedFiles(
  files: Pick<FileToUpload, 'fileName'>[],
  inlineComponents?: number,
  inlineLibrary?: InlineLibrary
): void {
  const elementLabel = getInlineElementsLabel(inlineLibrary);
  logger.message(
    chalk.cyan('Files found in project:') +
      '\n' +
      files
        .map((file) => {
          if (file.fileName === TEMPLATE_FILE_NAME) {
            return `- <${elementLabel}>${inlineComponents ? ` (${inlineComponents})` : ''}`;
          }
          return `- ${file.fileName}`;
        })
        .join('\n')
  );
}

/**
 * Helper: Log the translations a download would request and where each would be written
 */
export function logTranslationsToRequest(
  files: Pick<FileToUpload, 'fileName'>[],
  locales: string[],
  fileMapping: FileMapping,
  inlineLibrary?: InlineLibrary
): void {
  const elementLabel = getInlineElementsLabel(inlineLibrary);
  const translations = files.flatMap(({ fileName }) =>
    locales.flatMap((locale) => {
      const outputPath = fileMapping[locale]?.[fileName];
      if (!outputPath) return [];
      const label =
        fileName === TEMPLATE_FILE_NAME ? `<${elementLabel}>` : fileName;
      return [`- ${label} (${locale}) → ${outputPath}`];
    })
  );
  logger.message(
    translations.length > 0
      ? chalk.cyan('Translations that would be requested:') +
          '\n' +
          translations.join('\n')
      : 'No translations would be requested.'
  );
}
