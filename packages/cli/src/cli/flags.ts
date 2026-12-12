import { Command, InvalidArgumentError } from 'commander';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { findFilepath } from '../fs/findFilepath.js';
import {
  DEFAULT_GIT_REMOTE_NAME,
  DEFAULT_TIMEOUT_SECONDS,
} from '../utils/constants.js';

// Body-only: commander prefixes the error and names the flag and value.
const invalidTimeoutError = createDiagnosticMessage({
  whatHappened: 'Timeout must be a non-negative whole number of seconds',
});

/** Lets a command name the default locale when gt.config.json has none. */
export function attachDefaultLocaleFlag(command: Command) {
  return command.option(
    '--default-locale <locale>',
    'Default locale (e.g., en)'
  );
}

export function attachSharedFlags(command: Command) {
  command
    .option(
      '-c, --config <path>',
      'Filepath to config file, by default gt.config.json',
      findFilepath(['gt.config.json'])
    )
    .option('--api-key <key>', 'API key for General Translation cloud service')
    .option('--project-id <id>', 'General Translation project ID');
  return command;
}

/** Lets a command that extracts from source files use the cache in gt-lock.json. */
function attachExtractionCacheFlag(command: Command) {
  return command.option(
    '--experimental-extraction-cache',
    'Save extraction results in gt-lock.json and rescan only the source files that changed'
  );
}

/** The flags that choose the branch translations are uploaded to. */
function attachBranchFlags(command: Command) {
  return command
    .option(
      '--branch <branch>',
      'Specify a custom branch to use for translations'
    )
    .option(
      '--disable-branch-detection',
      'Disable additional branch detection and optimizations and use the manually specified branch',
      false
    )
    .option('--enable-branching', 'Enable branching for the project')
    .option(
      '--remote-name <name>',
      'Specify a custom remote name to use for branch detection',
      DEFAULT_GIT_REMOTE_NAME
    );
}

/** The flags of `gt migrate`: reading the project, the branch to upload to, and the version to migrate from. */
export function attachMigrateFlags(command: Command, sourceHelp?: string) {
  return attachInlineTranslateFlags(
    attachBranchFlags(
      attachDefaultLocaleFlag(attachSharedFlags(command))
        .option(
          '--locales <locales...>',
          'Space-separated list of locales (e.g., en fr es)'
        )
        .option(
          '--local',
          'Use ONLY if you do not use the platform. This updates files.gt.output in place and uploads nothing, so the platform could retranslate everything.'
        )
        .option(
          '--dry-run',
          'Report what would be carried over without uploading or writing translation files',
          false
        )
        .option(
          '--from-version <id>',
          'The version of your messages to migrate from. Defaults to the _versionId in gt.config.json, then the version in gt-lock.json'
        )
        .option(
          '--from-branch <id>',
          'The branch ID of the version to migrate from. Defaults to the _branchId in gt.config.json, then the branch in gt-lock.json'
        )
        .option(
          '--save-local',
          'Upload unsaved edits from your translation files as part of the platform migration (default: false; configurable via options.saveLocal in gt.config.json)'
        )
        .option(
          '--no-save-local',
          'Migrate the downloaded translations, not unsaved edits in your local translation files'
        )
    ),
    sourceHelp
  );
}

export function attachTranslateFlags(command: Command) {
  attachBranchFlags(
    attachDefaultLocaleFlag(
      attachSharedFlags(attachExtractionCacheFlag(command)).option(
        '--version-id <id>',
        'General Translation version ID'
      )
    )
      .option(
        '--locales <locales...>',
        'Space-separated list of locales (e.g., en fr es)'
      )
      .option(
        '--dry-run',
        'Dry run, do not send updates to the General Translation API',
        false
      )
      .option(
        '--timeout <seconds>',
        'Translation wait timeout in seconds',
        (value) => {
          if (!/^\d+$/.test(value)) {
            throw new InvalidArgumentError(invalidTimeoutError);
          }
          return Number(value);
        },
        DEFAULT_TIMEOUT_SECONDS
      )
      .option(
        '--save-local',
        'Detect and save local edits before enqueuing translations (default: false; configurable via options.saveLocal in gt.config.json)'
      )
      .option(
        '--no-save-local',
        'Skip detecting and saving local edits before enqueuing translations'
      )
      .option('--publish', 'Publish translations to the CDN', false)
      .option(
        '--experimental-localize-static-urls',
        'Triggering this will run a script after the cli tool that localizes all urls in content files. Currently only supported for md and mdx files.',
        false
      )
      .option(
        '--experimental-hide-default-locale',
        'When localizing static locales, hide the default locale from the path',
        false
      )
      .option(
        '--experimental-flatten-json-files',
        'Triggering this will flatten the json files into a single file. This is useful for projects that have a lot of json files.',
        false
      )
      .option(
        '--experimental-localize-static-imports',
        'Triggering this will run a script after the cli tool that localizes all static imports in content files. Currently only supported for md and mdx files.',
        false
      )
      .option(
        '--experimental-localize-relative-assets',
        'Triggering this will rewrite relative image asset URLs in translated md/mdx files to valid paths.',
        false
      )
      .option(
        '--force',
        'Force a retranslation, invalidating all existing cached translations if they exist.',
        false
      )
      .option(
        '--force-download',
        'Force download and overwrite local files, bypassing gt-lock.json checks.',
        false
      )
      .option(
        '--omit-config-ids',
        'Do not write _versionId or _branchId to gt.config.json'
      )
      .option(
        '--experimental-clear-locale-dirs',
        'Clear locale directories before downloading new translations',
        false
      )
  )
    .option(
      '--tag [value]',
      'Tag this translation run (auto-resolves from git if no value provided)'
    )
    .option(
      '-m, --message <message>',
      'Message to attach to the translation tag'
    );
  return command;
}

/**
 * Attaches flags necessary for parsing inline content
 * @param command - The command to attach the flags to
 * @returns The command with the inline content parsing flags attached
 */
function attachInlineContentParsingFlags(
  command: Command,
  sourceHelp?: string
) {
  return command
    .option(
      '--tsconfig <path>',
      'Path to custom jsconfig or tsconfig file',
      findFilepath(['./tsconfig.json', './jsconfig.json'])
    )
    .option('--dictionary <path>', 'Path to dictionary file')
    .option(
      '--src <paths...>',
      sourceHelp ??
        "Space-separated list of glob patterns containing the app's source code, by default 'src/**/*.{js,jsx,ts,tsx}' 'app/**/*.{js,jsx,ts,tsx}' 'pages/**/*.{js,jsx,ts,tsx}' 'components/**/*.{js,jsx,ts,tsx}'"
    );
}

/**
 * Attaches flags necessary for validating a project
 * @param command
 * @returns The command with the validate flags attached
 */
export function attachValidateFlags(command: Command, sourceHelp?: string) {
  return attachInlineContentParsingFlags(
    attachDefaultLocaleFlag(
      attachExtractionCacheFlag(command).option(
        '-c, --config <path>',
        'Filepath to config file, by default gt.config.json',
        findFilepath(['gt.config.json'])
      )
    ),
    sourceHelp
  );
}

/**
 * Attaches flags necessary for translating a project
 * @param command
 * @returns The command with the translate flags attached
 */
export function attachInlineTranslateFlags(
  command: Command,
  sourceHelp?: string
) {
  return attachInlineContentParsingFlags(
    command.option(
      '--ignore-errors',
      'Ignore errors encountered while scanning for inline content',
      false
    ),
    sourceHelp
  );
}
