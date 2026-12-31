import { existsSync } from 'node:fs';
import { Argument, Command, InvalidArgumentError, Option } from 'commander';
import {
  OrgApiKeyPermission,
  ProjectApiKeyPermission,
} from '@generaltranslation/api';
import { DEFAULT_TRANSLATIONS_DIR } from '../utils/constants.js';
import {
  applySetupConfig,
  configSchemaReference,
  mergeSetupConfig,
  type SetupConfigUpdate,
} from '../fs/config/setupConfig.js';
import { findFilepath } from '../fs/findFilepath.js';
import {
  displayHeader,
  promptText,
  logErrorAndExit,
  exitSync,
  promptConfirm,
  promptMultiSelect,
  promptSelect,
  promptGlobPatterns,
  setBannerAnimation,
} from '../console/logging.js';
import { logger } from '../console/logger.js';
import { describeApiError, lottieTranslateError } from '../console/index.js';
import { parseGlobPatterns } from '../console/promptParsing.js';
import path from 'node:path';
import {
  FilesOptions,
  Settings,
  SupportedFrameworks,
  SupportedLibraries,
  TranslateFlags,
  SharedFlags,
} from '../types/index.js';
import {
  generateSettings,
  type GenerateSettingsInput,
} from '../config/generateSettings.js';
import chalk from 'chalk';
import {
  FILE_EXT_TO_EXT_LABEL,
  SETUP_FILE_FORMATS,
  SUPPORTED_FILE_EXTENSIONS,
  type SetupFileFormat,
} from '../formats/files/supportedFiles.js';
import {
  executeReactSetup,
  resolveReactSetup,
  type ReactSetupPlan,
} from '../setup/wizard.js';
import { formatInitNextSteps, getInitNextSteps } from '../setup/nextSteps.js';
import { getPackageManager } from '../utils/packageManager.js';
import {
  isPackageInstalled,
  searchForPackageJson,
} from '../utils/packageJson.js';
import { getDesiredLocales } from '../setup/userInput.js';
import {
  areCredentialsSet,
  inspectCredentialsEnvFile,
} from '../utils/credentials.js';
import {
  checkDevelopmentProjectInputs,
  manualCredentialsGuidance,
  productionRuntimeKeyGuidance,
  provisionDevelopmentCredentials,
  resolveDevelopmentProject,
  signInForSetup,
} from '../setup/developmentCredentials.js';
import {
  exitIfUnsupportedSetupTarget,
  reactNativeSetupError,
} from '../setup/setupTarget.js';
import {
  asRecord,
  attachConfigureFlags,
  attachInitFlags,
  describeDefaults,
  displaySetupHeader,
  getConfiguredFramework,
  INIT_SOURCE_HELP,
  installWithProgress,
  OnboardingError,
  parseFilePatterns,
  readSetupConfig,
  reportJsonExitsBeforeOnboarding,
  resolvePackageManager,
  runOnboarding,
  setupConfigPath,
  validateSetupPattern,
  type ConfigureOptions,
  type InitOptions,
  type OnboardingSession,
} from '../setup/onboarding.js';
import { upload } from './commands/upload.js';
import {
  attachDefaultLocaleFlag,
  attachSharedFlags,
  attachTranslateFlags,
} from './flags.js';
import { registerBloodSetup } from './commands/bloodSetup.js';
import { handleStage } from './commands/stage.js';
import { handleSetupProject } from './commands/setupProject.js';
import { handleDownload } from './commands/download.js';
import {
  handleTranslate,
  postProcessTranslations,
} from './commands/translate.js';
import {
  getNeedsPostprocessing,
  clearDownloaded,
} from '../state/recentDownloads.js';
import {
  clearWarnings,
  getWarnings,
  setExitCodeForFailedUploads,
} from '../state/translateWarnings.js';
import { displayTranslateSummary } from '../console/displayTranslateSummary.js';
import { updateConfig } from '../fs/config/updateConfig.js';
import {
  createLoadTranslationsFile,
  findLoadTranslationsFiles,
} from '../fs/createLoadTranslationsFile.js';
import {
  saveLocalEdits,
  saveLocalEditsMessage,
} from '../api/saveLocalEdits.js';
import {
  hasValidCredentials,
  hasValidServiceLocales,
} from './commands/utils/validation.js';
import {
  processSharedStaticAssets,
  mirrorAssetsToLocales,
} from '../utils/sharedStaticAssets.js';
import { setupLocadex } from '../locadex/setupFlow.js';
import {
  detectFramework,
  getInlineRuntimes,
} from '../setup/detectFramework.js';
import {
  Libraries,
  NODE_LIBRARIES,
  REACT_LIBRARIES,
  type InlineLibrary,
} from '../types/libraries.js';
import { handleEnqueue } from './commands/enqueue.js';
import { splitMintlifyLanguageRefs } from '../utils/splitMintlifyLanguageRefs.js';
import { localizeMintlifyRedirects } from '../formats/files/postprocess/localizeMintlifyRedirects.js';
import {
  clearOrphanedFileNames,
  getOrphanedFileNames,
} from '../state/orphanedFileNames.js';
import { runMergeDriver, type MergeDriverName } from '../git/mergeDrivers.js';
import { setupGitMergeDrivers } from '../git/setupMergeDrivers.js';
import { warnReactPackageCompatibility } from '../utils/reactPackageCompatibility.js';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import {
  hasLogin,
  logout,
  UserAuthError,
  whoAmI,
} from '@generaltranslation/auth';
import { createUserAuthError } from '../auth/errors.js';
import { onAuthWarning } from '../auth/warning.js';
import { loginInteractively } from '../auth/interactiveLogin.js';
import { resolveConfig } from '../config/resolveConfig.js';
import { loadConfig, withJsonExtension } from '../fs/config/loadConfig.js';
import {
  getBuildToolSetup,
  getSetupDocsUrl,
  type ManualAction,
  type SetupResult,
} from '../setup/buildTools/index.js';
import { getLoaderUpdateActions } from '../setup/buildTools/shared/loader.js';
import { createClients, requireProject } from '../utils/api.js';
import { registerExtract } from './commands/extract.js';
import { handleApiCommand, type ApiCommandOptions } from './commands/api.js';

const ID_COMPATIBILITY_WARNING_COMMANDS = new Set([
  'download',
  'enqueue',
  'generate',
  'migrate',
  'setup',
  'stage',
  'translate',
  'validate',
]);
function createProjectCommandError(
  whatHappened: string,
  error: unknown
): string {
  return createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened,
    fix: describeApiError(error),
    details: formatDiagnosticErrorDetails(error),
  });
}

// Account-scoped requests reject project keys before sending anything.
const projectKeyProjectCreationError = createDiagnosticMessage({
  source: 'gt',
  severity: 'Error',
  whatHappened:
    'The API key is a project API key, which cannot create projects',
  fix: 'Use an Organization API key with org:projects:create',
  wayOut:
    'remove GT_API_KEY from your shell and your .env files and sign in with an account that has that permission',
});

const emptyApiKeyNameError = createDiagnosticMessage({
  whatHappened: 'The key name cannot be empty',
  fix: 'Pass a non-empty value with --name',
});

const projectApiKeyPermissions = new Set<string>(
  Object.values(ProjectApiKeyPermission)
);

function isProjectApiKeyPermission(
  permission: OrgApiKeyPermission
): permission is ProjectApiKeyPermission {
  return projectApiKeyPermissions.has(permission);
}

function parseApiKeyName(value: string): string {
  const name = value.trim();
  if (!name) throw new InvalidArgumentError(emptyApiKeyNameError);
  return name;
}

/** Credential failures keep their own diagnostic or get the setup context. */
async function withCredentialsError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OnboardingError) throw error;
    throw new Error(
      error instanceof UserAuthError
        ? error.message
        : createProjectCommandError(
            'Failed to set up the development credentials',
            error
          )
    );
  }
}

export type UploadOptions = {
  config?: string;
  apiKey?: string;
  projectId?: string;
  defaultLocale?: string;
};

export type GitSetupOptions = {
  config?: string;
  defaultLocale?: string;
  dryRun?: boolean;
  omitConfigIds?: boolean;
  driverCommand?: string;
};

type LocalTranslationGuidanceOptions = {
  generatedLoader: boolean;
  runtimeSetup: InlineRuntimeSetup;
  translationsDir: string;
};

type InlineRuntimeSetup = {
  runtimes: InlineLibrary[];
  ranReactSetup: boolean;
};

export class BaseCLI {
  protected library: SupportedLibraries;
  protected additionalModules: SupportedLibraries[];
  protected program: Command;
  // Constructor is shared amongst all CLI class types
  public constructor(
    program: Command,
    library: SupportedLibraries,
    additionalModules?: SupportedLibraries[]
  ) {
    this.program = program;
    this.library = library;
    this.additionalModules = additionalModules || [];

    this.program.option(
      '--skip-version-check',
      'Skip the monorepo GT package version consistency check'
    );
    this.program.option(
      '--suppress-id-compatibility-warning',
      'Suppress the React package ID compatibility warning'
    );
    this.program.option(
      '-q, --quiet',
      'Suppress informational output; only warnings and errors are shown'
    );
    this.program.option(
      '--no-animation',
      'Show the startup banner without animation'
    );
    // Select console routing for this command before anything else logs:
    // root hooks run before subclass hooks (version checks) and the action's
    // settings resolution. `gt api-key create` prints the new secret on
    // stdout, so its diagnostics go to stderr, as do commands writing JSON.
    // Every other command gets the historical default back
    // (main() routes startup output to stderr).
    this.program.hook('preAction', (thisCommand, actionCommand) => {
      logger.setConsoleOutput(
        actionCommand.parent?.name() === 'api-key' ||
          actionCommand.name() === 'extract' ||
          actionCommand.opts().json
          ? 'stderr'
          : 'stdout'
      );
      if (
        actionCommand.opts().json &&
        actionCommand.parent === thisCommand &&
        ['init', 'configure'].includes(actionCommand.name())
      ) {
        reportJsonExitsBeforeOnboarding(actionCommand.name());
      }
    });
    // Apply --quiet before any other hook or command action runs so the
    // singleton logger is muted for the rest of the invocation. The flag is a
    // global root option, so commander resolves it in any position and for
    // nested commands (e.g. `gt git setup --quiet`).
    this.program.hook('preAction', () => {
      logger.setQuiet(Boolean(this.program.opts().quiet));
      setBannerAnimation(this.program.opts().animation !== false);
    });
    this.program.hook('preAction', async (thisCommand, actionCommand) => {
      // Nested commands (e.g. `gt git setup`) can share leaf names with
      // translation commands; only direct children of the root qualify
      if (actionCommand.parent !== thisCommand) return;
      if (!ID_COMPATIBILITY_WARNING_COMMANDS.has(actionCommand.name())) return;
      await warnReactPackageCompatibility(
        Boolean(this.program.opts().suppressIdCompatibilityWarning)
      );
    });

    this.setupInitCommand();
    this.setupConfigureCommand();
    this.setupUploadCommand();
    this.setupUserAuthCommands();
    this.setupSendDiffsCommand();
    this.setupApiCommand();
    this.setupProjectCommands();
    this.setupApiKeyCommands();
    this.setupGitCommand();
    if (
      library === 'base' ||
      [...NODE_LIBRARIES, ...REACT_LIBRARIES].some((pkg) => pkg === library)
    ) {
      registerExtract(this.program);
    }
  }
  // Init is never called in a child class
  public init() {
    this.setupSetupProjectCommand();
    this.setupStageCommand();
    this.setupTranslateCommand();
    this.setupDownloadCommand();
    this.setupEnqueueCommand();
  }
  // Execute is called by the main program
  public execute() {
    // If no command is specified, run 'init'
    if (process.argv.length <= 2) {
      process.argv.push('init');
    }
  }

  protected setupSetupProjectCommand(): void {
    attachTranslateFlags(
      this.program
        .command('setup')
        .description(
          'Upload source files and setup the project for translation'
        ),
      this.library
    ).action(async (initOptions: TranslateFlags) => {
      displayHeader('Uploading source files and setting up project...');
      await this.handleSetupProject(initOptions);
      logger.endCommand('Done!');
    });
  }

  protected setupStageCommand(): void {
    attachTranslateFlags(
      this.program
        .command('stage')
        .description(
          'Submits the project to the General Translation API for translation. Translations created using this command will require human approval.'
        ),
      this.library
    ).action(async (initOptions: TranslateFlags) => {
      displayHeader(
        'Staging project for translation with approval required...'
      );
      await this.handleStage(initOptions);
      logger.endCommand('Done!');
    });
  }

  /**
   * Enqueues translations for a given set of files
   * @param initOptions - The options for the command
   * @returns The results of the command
   */
  protected setupEnqueueCommand(): void {
    attachTranslateFlags(
      this.program
        .command('enqueue')
        .description('Enqueues translations for a given set of files'),
      this.library
    ).action(async (initOptions: TranslateFlags) => {
      displayHeader('Enqueuing translations...');
      await this.handleEnqueue(initOptions);
      logger.endCommand('Done!');
    });
  }

  /**
   * Downloads translations that were originally staged
   * @param initOptions - The options for the command
   * @returns The results of the command
   */
  protected setupDownloadCommand(): void {
    attachTranslateFlags(
      this.program
        .command('download')
        .description('Download translations that were originally staged'),
      this.library
    ).action(async (initOptions: TranslateFlags) => {
      displayHeader('Downloading translations...');
      await this.handleDownload(initOptions);
      logger.endCommand('Done!');
    });
  }

  protected setupTranslateCommand(): void {
    attachTranslateFlags(
      this.program
        .command('translate')
        .description('Translate your project using General Translation'),
      this.library
    ).action(async (initOptions: TranslateFlags) => {
      displayHeader('Starting translation...');
      await this.handleTranslate(initOptions);
      logger.endCommand('Done!');
    });
  }

  protected setupSendDiffsCommand(): void {
    attachDefaultLocaleFlag(
      attachSharedFlags(
        this.program
          .command('save-local')
          .description(
            'Save local edits for all configured files by sending diffs (no translation enqueued)'
          )
      )
    )
      .option('--publish', 'Publish translations to the CDN', false)
      .action(async (initOptions: SharedFlags) => {
        displayHeader('Saving local edits...');
        const settings = await this.projectSettings(initOptions);
        if (!hasValidCredentials(settings) || !hasValidServiceLocales(settings))
          return exitSync(1);
        const outcome = await saveLocalEdits(settings);
        const failed =
          !outcome.succeeded ||
          getWarnings().some((w) => w.category.startsWith('failed_'));
        displayTranslateSummary();
        clearWarnings();
        logger.endCommand(
          failed
            ? 'Some local edits could not be saved or published. See the warnings above.'
            : saveLocalEditsMessage(outcome)
        );
        if (!outcome.succeeded) exitSync(1);
      });
  }

  protected setupApiCommand(): void {
    attachSharedFlags(
      this.program
        .command('api [endpoint]')
        .description('Make an authenticated request to the GT API')
        .option('-X, --method <method>', 'HTTP method', 'GET')
        .option('--input <file>', 'Request body file, or - for standard input')
        .option(
          '-H, --header <header>',
          'Request header in "Key: Value" format',
          (header, headers: string[] | undefined) => [
            ...(headers ?? []),
            header,
          ]
        )
        .option('-i, --include', 'Include response status and headers')
        .option(
          '--spec',
          'Print the bundled OpenAPI specification, or only the operations matching [endpoint] (path or operation ID) with references resolved'
        )
        .addOption(
          new Option(
            '--list',
            'List the method, path, operation ID, and summary of every API operation'
          ).conflicts('spec')
        )
    ).action((endpoint, options: ApiCommandOptions) =>
      handleApiCommand(endpoint, options)
    );
  }

  protected setupProjectCommands(): void {
    const projectCommand = this.program
      .command('project')
      .description('Manage General Translation projects');

    attachSharedFlags(
      projectCommand
        .command('create')
        .description(
          'Create a General Translation project using an organization API key'
        )
        .requiredOption('--org-id <orgId>', 'Organization ID')
        .requiredOption('--name <name>', 'Project name')
        .requiredOption('--default-locale <locale>', 'Project default locale')
        .option('--cdn-enabled', 'Enable CDN delivery', false)
    ).action(async (options) => {
      try {
        const settings = await generateSettings(options);
        // Project creation happens before a project ID exists.
        if (!hasValidServiceLocales(settings)) return exitSync(1);
        const { account } = createClients(settings);
        if (!account) return logErrorAndExit(projectKeyProjectCreationError);
        const project = await account.org(options.orgId).createProject({
          name: options.name,
          defaultLocale: options.defaultLocale,
          cdnEnabled: options.cdnEnabled,
        });
        logger.info(`Created ${project.name} (${project.id})`);
      } catch (error) {
        return logErrorAndExit(
          createProjectCommandError('Failed to create the project', error)
        );
      }
    });

    attachSharedFlags(
      projectCommand
        .command('status')
        .description('Check the status of a project setup job')
        .argument('<job-id>', 'Setup job ID')
    ).action(async (jobId, options) => {
      try {
        const settings = await generateSettings(options, undefined, {
          beforeSetup: true,
        });
        if (!hasValidCredentials(settings)) return exitSync(1);
        const {
          results: [job],
        } = await requireProject(settings).queryJobs([jobId]);
        if (!job) {
          throw new Error(
            createDiagnosticMessage({
              whatHappened: `The API returned no status for job ${jobId}`,
            })
          );
        }
        logger.info(job.status);
      } catch (error) {
        return logErrorAndExit(
          createProjectCommandError(
            'Failed to check the project setup status',
            error
          )
        );
      }
    });
  }

  protected setupApiKeyCommands(): void {
    const apiKeyCommand = this.program
      .command('api-key')
      .description(
        'Manage API keys for the configured project or an organization'
      );

    attachSharedFlags(
      apiKeyCommand
        .command('create')
        .description(
          'Create a project API key, or an organization API key with --org-id, with the requested permissions and print it once'
        )
        .requiredOption('--name <name>', 'Key name', parseApiKeyName)
        .option(
          '--org-id <orgId>',
          'Create an organization API key for this organization instead (requires gt login)'
        )
        // Validated before any request; the server grants the requested set
        // all-or-nothing, so omitting permissions would delegate everything.
        .addOption(
          new Option('--permission <permissions...>', 'Permissions to grant')
            .choices(Object.values(OrgApiKeyPermission))
            .makeOptionMandatory()
        )
    ).action(
      async (
        options: SharedFlags & {
          name: string;
          orgId?: string;
          permission: OrgApiKeyPermission[];
        }
      ) => {
        const projectPermissions = options.permission.filter(
          isProjectApiKeyPermission
        );
        const orgOnlyPermissions = options.permission.filter(
          (permission) => !isProjectApiKeyPermission(permission)
        );
        if (!options.orgId && orgOnlyPermissions.length > 0) {
          return logErrorAndExit(
            createDiagnosticMessage({
              whatHappened: `${orgOnlyPermissions.join(', ')} can only be granted to organization API keys`,
              fix: 'Pass --org-id, or remove those permissions',
            })
          );
        }
        try {
          const settings = await generateSettings(options, undefined, {
            beforeSetup: true,
          });
          let key: string;
          if (options.orgId) {
            // No API key can create organization keys, so always send the
            // signed-in user's token, even when an API key is configured.
            const { account } = createClients({
              ...settings,
              apiKey: undefined,
              projectId: undefined,
            });
            const apiKey = await account!.org(options.orgId).createApiKey({
              name: options.name,
              permissions: options.permission,
            });
            key = apiKey.key;
          } else {
            if (!hasValidCredentials(settings)) return exitSync(1);
            const apiKey = await requireProject(settings).createApiKey({
              name: options.name,
              permissions: projectPermissions,
            });
            key = apiKey.key;
          }
          // Raw stdout: the secret is shown once and never reaches the log file.
          process.stdout.write(`${key}\n`);
        } catch (error) {
          return logErrorAndExit(
            error instanceof UserAuthError
              ? error.message
              : createProjectCommandError('Failed to create the API key', error)
          );
        }
      }
    );
  }

  protected setupGitCommand(): void {
    const gitCommand = this.program
      .command('git')
      .description('Configure Git integrations for General Translation');

    attachDefaultLocaleFlag(
      gitCommand
        .command('setup')
        .description('Set up GT merge drivers for generated translation files')
    )
      .option(
        '-c, --config <path>',
        'Filepath to config file, by default gt.config.json',
        findFilepath(['gt.config.json'])
      )
      .option('--dry-run', 'Print changes without writing files', false)
      .option(
        '--omit-config-ids',
        'Persist omitConfigIds and remove generated config IDs'
      )
      .option(
        '--driver-command <command>',
        'Command Git should use to invoke gt, e.g. "pnpm exec gt"'
      )
      .action(async (options: GitSetupOptions) => {
        displayHeader('Setting up GT Git merge drivers...');
        const settings = await generateSettings(options, undefined, {
          requireConfig: true,
        });
        const omitConfigIds = await this.resolveGitSetupOmitConfigIds(
          options,
          settings
        );
        const result = await setupGitMergeDrivers(settings, {
          dryRun: options.dryRun,
          omitConfigIds,
          driverCommand: options.driverCommand,
        });

        for (const line of result.addedAttributes) {
          logger.step(
            `${options.dryRun ? 'Would add' : 'Added'} ${chalk.cyan(
              line
            )} to ${chalk.cyan(result.gitattributesPath)}`
          );
        }
        if (result.addedAttributes.length === 0) {
          logger.info(`${chalk.cyan('.gitattributes')} is already configured.`);
        }

        for (const args of result.gitConfigCommands) {
          logger.step(
            `${options.dryRun ? 'Would run' : 'Configured'} ${chalk.cyan(
              `git config --local ${args.join(' ')}`
            )}`
          );
        }

        if (result.updatedConfig) {
          logger.step(
            `${options.dryRun ? 'Would persist' : 'Persisted'} ${chalk.cyan(
              'omitConfigIds: true'
            )} in ${chalk.cyan(settings.config)}`
          );
        } else if (options.dryRun && !settings.omitConfigIds) {
          logger.info(
            `Run without ${chalk.cyan('--dry-run')} to be prompted to persist ${chalk.cyan(
              'omitConfigIds: true'
            )}, or pass ${chalk.cyan('--omit-config-ids')}.`
          );
        }

        for (const warning of result.warnings) {
          logger.warn(chalk.yellow(warning));
        }

        logger.endCommand(
          options.dryRun
            ? 'Dry run complete.'
            : 'GT Git merge drivers configured.'
        );
      });

    gitCommand
      .command('merge-driver', { hidden: true })
      .addArgument(
        new Argument('<driver>', 'Merge driver name').choices([
          'gt-lock',
          'gtjson',
        ])
      )
      .argument('<base>', 'Common ancestor file')
      .argument('<ours>', 'Current branch file')
      .argument('<theirs>', 'Incoming branch file')
      .argument('[path]', 'Merged path')
      .action(
        (
          driver: MergeDriverName,
          base: string,
          ours: string,
          theirs: string
        ) => {
          const result = runMergeDriver(driver, base, ours, theirs);
          if (!result.ok) {
            logger.error(result.reason);
            exitSync(1);
          }
        }
      );
  }

  protected async resolveGitSetupOmitConfigIds(
    options: GitSetupOptions,
    settings: Settings
  ): Promise<boolean> {
    if (options.omitConfigIds) return true;
    // Already opted in: persist again so stale config IDs still get removed
    if (settings.omitConfigIds) return true;
    if (options.dryRun || !process.stdin.isTTY || !process.stdout.isTTY) {
      return false;
    }
    return promptConfirm({
      message:
        'Also set omitConfigIds: true to reduce gt.config.json merge conflicts?',
      defaultValue: true,
    });
  }

  protected projectSettings(flags: GenerateSettingsInput) {
    return generateSettings(flags, undefined, { requireConfig: true });
  }

  protected async handleSetupProject(
    initOptions: TranslateFlags
  ): Promise<void> {
    const settings = await this.projectSettings(initOptions);

    // Preprocess shared static assets if configured (move + rewrite sources)
    await processSharedStaticAssets(settings);

    await handleSetupProject(initOptions, settings, this.library);
    displayTranslateSummary();
    setExitCodeForFailedUploads();
    clearWarnings();
  }

  protected async handleStage(initOptions: TranslateFlags): Promise<void> {
    const settings = await this.projectSettings(initOptions);

    // Preprocess shared static assets if configured (move + rewrite sources)
    await processSharedStaticAssets(settings);

    if (!settings.stageTranslations) {
      // Update settings.stageTranslations to true
      settings.stageTranslations = true;
      await updateConfig(settings.config, {
        stageTranslations: true,
      });
    }
    await handleStage(initOptions, settings, this.library, true);
    displayTranslateSummary();
    setExitCodeForFailedUploads();
    clearWarnings();
  }

  /**
   * Enqueues translations for a given set of files
   * @param initOptions - The options for the command
   * @returns The results of the command
   */
  protected async handleEnqueue(initOptions: TranslateFlags): Promise<void> {
    const settings = await this.projectSettings(initOptions);
    await handleEnqueue(initOptions, settings, this.library);
  }

  /**
   * Downloads translations that were originally staged
   * @param initOptions - The options for the command
   * @returns The results of the command
   */
  protected async handleDownload(initOptions: TranslateFlags): Promise<void> {
    const settings = await this.projectSettings(initOptions);
    await handleDownload(initOptions, settings, this.library);
    await this.finalizeDownloadedTranslations(settings);
  }

  protected async handleTranslate(initOptions: TranslateFlags): Promise<void> {
    const settings = await this.projectSettings(initOptions);

    // Preprocess shared static assets if configured (move + rewrite sources)
    await processSharedStaticAssets(settings);

    if (!settings.stageTranslations) {
      // Lottie translations finish asynchronously server-side (layout
      // refinement runs after the translation job completes), so the immediate
      // translate flow would try to download them before they're ready. Only
      // the stage + download flow supports them.
      if (settings.files?.resolvedPaths.lottie?.length) {
        return logErrorAndExit(lottieTranslateError);
      }
      const results = await handleStage(
        initOptions,
        settings,
        this.library,
        false
      );
      if (results) {
        await handleTranslate(
          initOptions,
          settings,
          results.fileVersionData,
          results.jobData,
          results.branchData,
          results.publishMap,
          results.inlineLibrary
        );
      }
    } else {
      await handleDownload(initOptions, settings, this.library);
    }
    await this.finalizeDownloadedTranslations(settings);
  }

  /**
   * Postprocesses the translations downloaded in this run and reports the
   * summary. Shared by translate and download so both write the same output.
   * @param settings - The settings for the command
   */
  protected async finalizeDownloadedTranslations(
    settings: Settings
  ): Promise<void> {
    // Only postprocess files downloaded in this run
    const include = getNeedsPostprocessing();
    if (include.size > 0) {
      await postProcessTranslations(settings, include);
    }
    // Split Mintlify language entries into $ref files to keep docs.json small
    await splitMintlifyLanguageRefs(settings);
    // Localize redirects for pages this run renamed or removed. Runs after the
    // split, which can rewrite $ref files such as redirects.json
    const orphanedFileNames = getOrphanedFileNames();
    if (orphanedFileNames) {
      const added = localizeMintlifyRedirects(settings, orphanedFileNames);
      if (added.length > 0) {
        logger.success(
          `Added ${added.length} localized redirect${added.length === 1 ? '' : 's'}`
        );
      }
    }
    clearOrphanedFileNames();
    // Mirror assets after translations are downloaded and locale dirs are populated
    await mirrorAssetsToLocales(settings);
    clearDownloaded();
    displayTranslateSummary();
    setExitCodeForFailedUploads();
    clearWarnings();
  }

  protected setupUploadCommand(): void {
    attachTranslateFlags(
      this.program
        .command('upload')
        .description('Upload source files and translations'),
      this.library
    ).action(async (initOptions: UploadOptions) => {
      displayHeader('Starting upload...');
      const settings = await this.projectSettings(initOptions);

      const options = { ...initOptions, ...settings };

      await this.handleUploadCommand(options);
      logger.endCommand('Done!');
    });
  }

  protected setupUserAuthCommands(): void {
    this.program
      .command('login')
      .description('Sign in to your General Translation account')
      .option(
        '--no-browser',
        'Do not open a browser; show a sign-in URL to use on any device instead'
      )
      .option(
        '-c, --config <path>',
        'Filepath to config file, by default gt.config.json'
      )
      .action(async (options: { browser: boolean; config?: string }) => {
        displayHeader('Signing in to General Translation...');
        try {
          // Tokens are bound to one API resource, so log in to the configured one.
          const baseUrl = (
            options.config
              ? loadConfig(withJsonExtension(options.config))
              : resolveConfig(process.cwd())?.config
          )?.baseUrl;
          await loginInteractively(baseUrl, options.browser);
          logger.endCommand('You are now signed in.');
        } catch (error) {
          logErrorAndExit(createUserAuthError('Sign in failed', error));
        }
      });

    this.program
      .command('logout')
      .description('Sign out of your General Translation account')
      .action(async () => {
        try {
          await logout({ onWarning: onAuthWarning });
          logger.endCommand('Signed out successfully.');
        } catch (error) {
          logErrorAndExit(createUserAuthError('Sign out failed', error));
        }
      });

    this.program
      .command('whoami')
      .description('Show the signed-in General Translation account')
      .action(async () => {
        try {
          const user = await whoAmI({ onWarning: onAuthWarning });
          logger.message(user.email ?? user.name ?? user.sub);
        } catch (error) {
          logErrorAndExit(
            createUserAuthError('Could not load your account', error)
          );
        }
      });
  }

  protected setupInitCommand(): void {
    if (this.library === 'base' && existsSync('package.blood')) {
      registerBloodSetup(this.program, 'install');
      return;
    }
    attachInitFlags(
      this.program
        .command('init')
        .description(
          'Run the setup wizard to configure your project for General Translation. Flags answer its questions; unanswered ones are asked, or listed as missing with --no-interactive'
        ),
      INIT_SOURCE_HELP
    ).action((options: InitOptions) => this.handleInitWizard(options));
  }

  protected async handleInitWizard(options: InitOptions): Promise<void> {
    await runOnboarding('init', options, async (session) => {
      await exitIfUnsupportedSetupTarget();
      displaySetupHeader(session, 'Running setup wizard...');

      const detected = await detectFramework();
      // Stop before any change rather than set React Native up as web React.
      if (detected.type === 'react-native') {
        throw new OnboardingError(reactNativeSetupError);
      }
      const reactDetected = detected.type === 'react' ? detected : undefined;
      if (options.framework && !reactDetected) {
        session.reject(
          '--framework applies only to projects detected as React applications'
        );
      }
      const configFilepath = setupConfigPath(options);
      const configured = getConfiguredFramework(
        readSetupConfig(configFilepath)
      );
      const configuredReact =
        configured !== 'mintlify' ? configured : undefined;
      // Explicit --defaults / --no-defaults also answer the Locadex gate.
      if (options.defaults !== undefined) session.defaults = options.defaults;
      const gateFramework = options.framework ?? configured ?? detected.name;
      if (gateFramework === 'mintlify' || gateFramework === 'next-app') {
        const useLocadex = await session.answer('--locadex', {
          explicit: options.locadex,
          recommended: false,
          ask: () =>
            promptConfirm({
              message:
                gateFramework === 'mintlify'
                  ? `Mintlify project detected. Would you like to connect to GitHub so that the Locadex AI Agent can translate your project automatically?`
                  : `Next.js App Router detected. Would you like to connect to GitHub so that the Locadex AI Agent can set up your project automatically?`,
              defaultValue: false,
            }),
        });
        if (useLocadex) {
          session.assertResolved();
          const url = await setupLocadex(
            await generateSettings({ config: options.config }, undefined, {
              beforeSetup: true,
            }),
            { openBrowser: session.interactive }
          );
          session.emit({ type: 'handoff', url, reason: 'locadex' });
          logger.endCommand(
            'Once installed, Locadex will open a PR to your repository. See the docs for more information: https://generaltranslation.com/docs/locadex'
          );
          return { outcome: 'needs_human_action', url };
        }
      } else if (options.locadex) {
        session.reject(
          '--locadex applies only to Mintlify and Next.js App Router projects'
        );
      }

      const shownFramework = reactDetected && {
        ...reactDetected,
        name: options.framework ?? configuredReact ?? reactDetected.name,
      };
      // Without --defaults, a noninteractive run uses no defaults.
      session.defaults =
        (await session.answer('--defaults', {
          explicit: options.defaults,
          fallback: false,
          ask: () =>
            promptConfirm({
              message: `Would you like to use the recommended General Translation defaults? ${chalk.dim(`(${describeDefaults(shownFramework)})`)}`,
              defaultValue: true,
            }),
        })) === true;

      const resolvedSetup = reactDetected
        ? await resolveReactSetup(
            session,
            options,
            reactDetected,
            configuredReact
          )
        : undefined;
      // A skipped setup only names the framework; the app is left unchanged.
      const reactSetup =
        resolvedSetup && !('skipped' in resolvedSetup)
          ? resolvedSetup
          : undefined;
      // flag > gt.config.json > detection, used for every later step.
      const framework =
        resolvedSetup?.framework ??
        options.framework ??
        configured ??
        detected.name;
      const nextSteps = await this.handleInitCommand(session, options, {
        configFilepath,
        framework,
        missingRuntime:
          'missingRuntime' in detected ? detected.missingRuntime : undefined,
        saveFramework: Boolean(resolvedSetup || options.framework),
        reactSetup,
        skippedReactSetup: Boolean(resolvedSetup && !reactSetup),
        keepAppSource: !reactSetup,
      });

      if (reactSetup && nextSteps) {
        logger.endCommand(formatInitNextSteps(nextSteps));
        return { outcome: 'success', nextSteps };
      }
      logger.endCommand(
        'Done! Check out our docs for more information on how to use General Translation: https://generaltranslation.com/docs'
      );
      return { outcome: 'success', nextSteps };
    });
  }

  protected setupConfigureCommand(): void {
    attachConfigureFlags(
      this.program
        .command('configure')
        .description(
          'Configure your project for General Translation. This will create a gt.config.json file in your codebase. Flags answer its questions; unanswered ones are asked, or listed as missing with --no-interactive'
        ),
      INIT_SOURCE_HELP
    ).action((options: ConfigureOptions) =>
      this.handleConfigureCommand(options)
    );
  }

  protected async handleConfigureCommand(
    options: ConfigureOptions,
    command: string = 'configure'
  ): Promise<void> {
    await runOnboarding(command, options, async (session) => {
      await exitIfUnsupportedSetupTarget();
      displaySetupHeader(session, 'Configuring project...');

      logger.info(
        'Welcome! This tool will help you configure your gt.config.json file. See the docs: https://generaltranslation.com/docs/cli/reference/config for more information.'
      );

      // Configure only offers the defaults when asked with --defaults.
      session.defaults = options.defaults ?? false;
      const detected = await detectFramework();
      const configFilepath = setupConfigPath(options);
      // Detection only picks env names here; it is not saved. React Native
      // keeps the generic React env names configure has always written.
      const framework =
        getConfiguredFramework(readSetupConfig(configFilepath)) ??
        (detected.type === 'react-native' ? 'react' : detected.name);
      const nextSteps = await this.handleInitCommand(session, options, {
        configFilepath,
        framework,
        missingRuntime:
          'missingRuntime' in detected ? detected.missingRuntime : undefined,
        keepAppSource: command === 'init',
      });

      logger.endCommand(
        'Done! Make sure you have an API key and project ID to use General Translation. Get them on the dashboard: https://generaltranslation.com/dashboard'
      );
      return { outcome: 'success', nextSteps };
    });
  }

  protected async handleUploadCommand(
    settings: Settings & UploadOptions
  ): Promise<void> {
    if (!settings.files) {
      return;
    }

    // Process all file types at once with a single call
    await upload(settings);
    displayTranslateSummary();
    setExitCodeForFailedUploads();
    clearWarnings();
  }

  /** Describes installed runtimes without changing historical package lookup. */
  protected getInlineRuntimeSetup(
    packageJson: Record<string, unknown>,
    ranReactSetup: boolean = false
  ): InlineRuntimeSetup {
    return { runtimes: getInlineRuntimes(packageJson), ranReactSetup };
  }

  protected isInlineRuntimeInstalled(
    packageJson: Record<string, unknown>
  ): boolean {
    return getInlineRuntimes(packageJson).length > 0;
  }

  protected usesAppLoader(runtimeSetup: InlineRuntimeSetup): boolean {
    return (
      runtimeSetup.ranReactSetup ||
      REACT_LIBRARIES.some((lib) => runtimeSetup.runtimes.includes(lib)) ||
      this.initializerRuntimes(runtimeSetup).length === 0
    );
  }

  private initializerRuntimes({ runtimes }: InlineRuntimeSetup) {
    return runtimes.filter(
      (runtime) =>
        runtime === Libraries.GT_VUE || runtime === Libraries.GT_SVELTE
    );
  }

  /** Returns framework guidance after selecting local translation storage. */
  protected getLocalTranslationGuidance({
    generatedLoader,
    runtimeSetup,
    translationsDir,
  }: LocalTranslationGuidanceOptions): string | undefined {
    const guidance: string[] = [];
    if (generatedLoader) {
      guidance.push(`Created ${chalk.cyan('loadTranslations.js')} file for local translations.
Make sure to add this function to your app configuration.
See https://generaltranslation.com/en/docs/next/guides/local-tx`);
    }
    for (const runtime of this.initializerRuntimes(runtimeSetup)) {
      guidance.push(`GT will write local translation files to ${translationsDir}.
Pass loadTranslations to initializeGT() or initializeGTSPA() to load ${path.join(translationsDir, '[locale].json')}.
See https://www.npmjs.com/package/${runtime}`);
    }
    return guidance.length > 0 ? guidance.join('\n') : undefined;
  }

  /**
   * Resolves every configuration answer and validates the resulting config,
   * checks the project and signs in before the first change, then applies
   * the React setup, gt.config.json, installs and development credentials.
   */
  protected async handleInitCommand(
    session: OnboardingSession,
    options: ConfigureOptions,
    setup: {
      /** Chosen once by the entry point from the detected framework. */
      configFilepath: string;
      /** Resolved framework; drives storage, env names and build-tool setup. */
      framework?: SupportedFrameworks;
      missingRuntime?: InlineLibrary;
      /** Write the framework even when no build-tool setup saves it. */
      saveFramework?: boolean;
      reactSetup?: ReactSetupPlan;
      /** The app still needs a GT runtime the wizard could not set up. */
      skippedReactSetup?: boolean;
      /** Init without the React setup never changes application source. */
      keepAppSource?: boolean;
    }
  ): Promise<string[] | undefined> {
    const { configFilepath, reactSetup } = setup;
    const buildTool = getBuildToolSetup(setup.framework);
    const cwd = process.cwd();
    const existingConfig = readSetupConfig(configFilepath);
    const packageJson =
      reactSetup?.packageJson ?? (await searchForPackageJson());
    const runtimeSetup: InlineRuntimeSetup = packageJson
      ? this.getInlineRuntimeSetup(
          packageJson,
          Boolean(reactSetup || setup.skippedReactSetup)
        )
      : { runtimes: [], ranReactSetup: false };
    const isUsingGT =
      runtimeSetup.ranReactSetup || runtimeSetup.runtimes.length > 0;
    if (
      setup.missingRuntime &&
      (session.command === 'init' || isUsingGT || options.storage)
    ) {
      throw new OnboardingError(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Error',
          whatHappened: `This project does not declare ${setup.missingRuntime} in package.json`,
          reassurance: 'Nothing was changed',
          fix: `Install ${setup.missingRuntime}, then rerun \`npx gt ${session.command}\``,
        })
      );
    }
    const desiredLocales = await getDesiredLocales(
      session,
      existingConfig,
      options
    );
    const { defaultLocale } = desiredLocales;
    // Next.js i18n routing requires its default locale in locales, and the
    // Pages Router quickstart passes the gt.config.json locales to it.
    const locales =
      setup.framework === 'next-pages' &&
      defaultLocale &&
      desiredLocales.locales &&
      !desiredLocales.locales.includes(defaultLocale)
        ? [defaultLocale, ...desiredLocales.locales]
        : desiredLocales.locales;

    const existingFiles = asRecord(existingConfig.files) ?? {};
    const existingGt = asRecord(existingFiles.gt);
    const configuredOutput =
      typeof existingGt?.output === 'string' ? existingGt.output : undefined;
    const publishesGt =
      (existingGt?.publish ?? existingConfig.publish) === true;
    const configuredStorage = configuredOutput
      ? 'local'
      : publishesGt
        ? 'cdn'
        : undefined;

    // Where GT translations are stored
    const storage = !isUsingGT
      ? undefined
      : await session.answer<'local' | 'cdn'>('--storage', {
          explicit: options.storage,
          configured: configuredStorage,
          recommended: 'local',
          ask: () =>
            promptSelect<'local' | 'cdn'>({
              message: `Would you like to save translation files locally or use the General Translation CDN to store them?`,
              options: [
                { value: 'local', label: 'Save locally' },
                { value: 'cdn', label: 'Use CDN' },
              ],
              defaultValue: 'local',
            }),
        });

    const defaultTranslationsDir =
      buildTool?.defaultTranslationsDir ?? DEFAULT_TRANSLATIONS_DIR;
    const outputMatch = configuredOutput?.match(
      /^(?:(.+)[\\/])?\[locale\]\.json$/
    );
    const configuredTranslationsDir = outputMatch
      ? (outputMatch[1] ?? '.')
      : undefined;
    const translationsDir =
      storage === 'local'
        ? await session.answer('--translations-dir', {
            explicit: options.translationsDir?.trim() || undefined,
            configured: configuredTranslationsDir,
            recommended: defaultTranslationsDir,
            ask: async () =>
              (
                await promptText({
                  message:
                    'What is the path to the directory where you would like to store your translation files?',
                  defaultValue: defaultTranslationsDir,
                })
              ).trim() || defaultTranslationsDir,
          })
        : undefined;

    const filePatterns = parseFilePatterns(session, options.filePatterns);
    const selectedFormats = options.fileFormats?.filter(
      (format): format is SetupFileFormat => format !== 'none'
    );
    if (
      options.fileFormats?.includes('none') &&
      (selectedFormats?.length ?? 0) > 0
    ) {
      session.reject('--file-formats none cannot be combined with formats');
    }
    const configuredFormats = SETUP_FILE_FORMATS.filter(
      (format) => format in existingFiles
    );
    // Formats setup does not offer stay as configured and count as files.
    const otherFormats = SUPPORTED_FILE_EXTENSIONS.filter(
      (format) =>
        format in existingFiles &&
        !(SETUP_FILE_FORMATS as readonly string[]).includes(format)
    );
    const hasOtherFormats = otherFormats.length > 0;
    if (options.fileFormats && hasOtherFormats) {
      const kept = otherFormats.map((format) => `files.${format}`).join(', ');
      logger.warn(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Warning',
          whatHappened: `${kept} stays in ${configFilepath}`,
          why: '--file-formats only changes the formats setup offers',
          fix: `Remove ${kept} from ${configFilepath} to stop translating those files`,
        })
      );
    }
    const fileFormats = await session.answer<SetupFileFormat[]>(
      '--file-formats',
      {
        explicit:
          selectedFormats ??
          (filePatterns.size > 0 ? [...filePatterns.keys()] : undefined),
        configured:
          configuredFormats.length > 0 || hasOtherFormats
            ? configuredFormats
            : undefined,
        // GT projects need no other files; others must choose a format.
        recommended: isUsingGT ? [] : undefined,
        ask: () =>
          promptMultiSelect({
            message: !isUsingGT
              ? 'What is the format of your language resource files? Select as many as applicable.\nAdditionally, you can translate any other files you have in your project.'
              : `Do you have any additional files in this project to translate? For example, Markdown files for docs. ${chalk.dim(
                  '(To continue without selecting press Enter)'
                )}`,
            options: SETUP_FILE_FORMATS.map((format) => ({
              value: format,
              label: FILE_EXT_TO_EXT_LABEL[format],
            })),
            required: !isUsingGT,
          }),
      }
    );
    if (
      fileFormats &&
      fileFormats.length === 0 &&
      !isUsingGT &&
      !hasOtherFormats
    ) {
      session.reject(
        'No GT runtime is installed, so select at least one file format to translate'
      );
    }
    for (const format of filePatterns.keys()) {
      if (fileFormats && !fileFormats.includes(format)) {
        session.reject(
          `--file-patterns ${format}= needs ${format} in --file-formats`
        );
      }
    }

    const files: FilesOptions = {};
    for (const fileExtension of fileFormats ?? []) {
      const existingFormat = asRecord(existingFiles[fileExtension]);
      const configuredInclude = Array.isArray(existingFormat?.include)
        ? (existingFormat.include as string[])
        : undefined;
      const include = await session.answer(
        `--file-patterns ${fileExtension}=<glob>`,
        {
          explicit: filePatterns.get(fileExtension),
          configured: configuredInclude,
          recommended: [`./**/[locale]/*.${fileExtension}`],
          ask: async () =>
            parseGlobPatterns(
              await promptGlobPatterns({
                label: FILE_EXT_TO_EXT_LABEL[fileExtension],
                message: `${chalk.cyan(FILE_EXT_TO_EXT_LABEL[fileExtension])}: Enter a space-separated list of glob patterns matching the location of the ${FILE_EXT_TO_EXT_LABEL[fileExtension]} files you would like to translate.\nMake sure to include [locale] in the patterns.\nSee https://generaltranslation.com/docs/cli/reference/config#include for more information.`,
                defaultValue: `./**/[locale]/*.${fileExtension}`,
                validate: (value) =>
                  parseGlobPatterns(value)
                    .map(validateSetupPattern)
                    .find((problem) => problem !== true) ?? true,
              })
            ),
        }
      );
      // Configured patterns stay untouched; new ones keep other entry options.
      if (include && include !== configuredInclude) {
        files[fileExtension] = { ...existingFormat, include };
      }
    }
    // Standalone files inherit global publish, so storage changes only files.gt.
    if (translationsDir) {
      if (translationsDir !== configuredTranslationsDir) {
        files.gt = { output: path.join(translationsDir, `[locale].json`) };
      }
      if (options.storage === 'local' && publishesGt) {
        files.gt = { ...files.gt, publish: false };
      }
    } else if (storage === 'cdn' && !publishesGt) {
      files.gt = { publish: true };
    }

    const envFramework =
      setup.framework ?? getConfiguredFramework(existingConfig);
    // The effective project: an explicit ID replaces a configured one, which
    // replaces the environment's (resolved by generateSettings).
    const projectId =
      options.projectId ||
      (typeof existingConfig.projectId === 'string'
        ? existingConfig.projectId
        : undefined);
    const configUpdate: SetupConfigUpdate = {
      defaultLocale,
      locales,
      src: options.src,
      files: Object.keys(files).length > 0 ? files : undefined,
      framework:
        (setup.saveFramework && setup.framework) || buildTool?.framework,
      // An explicit switch to the CDN stops later runs inferring local files.
      clearGtOutput: storage === 'cdn' && configuredOutput !== undefined,
      // An explicit format list replaces the configured selection.
      removeFiles: selectedFormats
        ? configuredFormats.filter(
            (format) => !selectedFormats.includes(format)
          )
        : undefined,
    };
    session.assertResolved();

    // Validate what will be written, and use it for every later step.
    const { projectId: _writtenProjectId, ...effectiveConfig } =
      mergeSetupConfig(existingConfig, configUpdate);
    const settings = await generateSettings(
      { config: configFilepath, ...(projectId && { projectId }) },
      cwd,
      { resolvedConfig: effectiveConfig }
    );
    // Runtime credentials only count for the project this setup uses.
    const runtimeProjectId = settings.runtimeCredentials.projectId;
    const runtimeProjectMatches =
      runtimeProjectId === undefined || runtimeProjectId === settings.projectId;
    const credentialsSet = runtimeProjectMatches && areCredentialsSet(settings);
    const credentialsOption =
      (storage === 'local' && buildTool?.devCredentialsOption) ||
      '--dev-credentials';
    // Creating credentials talks to GT as the signed-in user unless an API
    // key is set. A development key in .env.local never stands in. An
    // obsolete stored login counts as signed out, so signing in replaces it.
    const canAuthenticate = async () =>
      Boolean(settings.apiKey) ||
      (await hasLogin({
        baseUrl: settings.baseUrl,
        onWarning: onAuthWarning,
      }));
    const provision =
      !credentialsSet &&
      (credentialsOption === '--live-translations'
        ? await session.answer('--live-translations', {
            explicit: options.liveTranslations ?? options.devCredentials,
            recommended: false,
            ask: () =>
              promptConfirm({
                message:
                  'Would you like to set up live development translations? This requires signing in or an API key.',
                defaultValue: false,
              }),
          })
        : await session.answer('--dev-credentials or --no-dev-credentials', {
            explicit: options.devCredentials,
            // Creating a key is never a default, so --defaults leaves this open.
            // The prompt names the sign-in so its Yes default is informed.
            ask: async () =>
              promptConfirm({
                message: (await canAuthenticate())
                  ? 'Would you like to set up a project ID and hot-reload key in .env.local?'
                  : 'Would you like to sign in to General Translation and set up a project ID and hot-reload key in .env.local?',
                defaultValue: true,
              }),
          })) === true;
    if (!runtimeProjectMatches && !provision) {
      session.reject(
        `The runtime credentials in the environment belong to project ${runtimeProjectId}, not ${settings.projectId}; pass --dev-credentials to replace them in .env.local`
      );
    }
    // An explicit ID is saved to gt.config.json when it replaces a
    // configured one or no new credentials will record it in .env.local.
    if (options.projectId && (existingConfig.projectId || !provision)) {
      configUpdate.projectId = options.projectId;
    }
    if (provision) {
      checkDevelopmentProjectInputs(
        session,
        settings,
        options,
        options.projectId
          ? '--project-id'
          : // An empty configured ID falls through to the environment.
            typeof existingConfig.projectId === 'string' &&
              existingConfig.projectId
            ? configFilepath
            : 'the environment'
      );
      await withCredentialsError(() => inspectCredentialsEnvFile(cwd, true));
    }

    if (reactSetup && buildTool) await buildTool.preflight(cwd);
    const installGT =
      packageJson !== null &&
      !isPackageInstalled('gt', packageJson, true, true) &&
      !buildTool?.skipsGTInstall(isUsingGT);
    const packageManager =
      reactSetup?.install || installGT
        ? await resolvePackageManager(session, options.packageManager)
        : undefined;

    session.assertResolved();

    if (provision && !(await canAuthenticate())) {
      await signInForSetup(session, settings.baseUrl);
    }
    const project = provision
      ? await withCredentialsError(() =>
          resolveDevelopmentProject(session, settings, options, cwd)
        )
      : undefined;
    session.assertResolved();

    // ----- Changes start here ----- //
    const resolvedLocales = locales as string[];

    if (reactSetup) {
      logger.info(`${chalk.yellow('[EXPERIMENTAL]')} Configuring project...`);
      if (reactSetup.install && packageManager) {
        await installWithProgress(
          session,
          reactSetup.install,
          packageManager,
          false
        );
      }
      await executeReactSetup(session, reactSetup, options);
      logger.step('Setting up project config...');
    }

    const reportManualAction = ({ whatHappened, fix }: ManualAction) => {
      session.humanActions.push(fix);
      logger.warn(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Warning',
          whatHappened,
          fix,
        })
      );
    };
    const reportSetupResult = ({ steps, manualActions }: SetupResult) => {
      for (const step of steps) session.step(step);
      manualActions.forEach(reportManualAction);
    };
    const translationFilesError = (error: unknown) =>
      new Error(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Error',
          whatHappened: `Could not create the translation files in ${translationsDir}`,
          details: formatDiagnosticErrorDetails(error),
          fix: 'Choose another --translations-dir or fix the path, then rerun the command',
        })
      );
    const buildToolContext = {
      appDirectory: cwd,
      configFilepath,
      defaultLocale: settings.defaultLocale,
      locales: resolvedLocales,
      translationsDir: storage === 'local' ? translationsDir : undefined,
      previousTranslationsDir: configuredTranslationsDir,
    };

    const usesAppLoader = this.usesAppLoader(runtimeSetup);
    let loaderGuidance: string | undefined;
    const cacheDisabled =
      effectiveConfig.cacheUrl === null || effectiveConfig.cacheUrl === '';
    const missingProject = !settings.projectId && !project;
    const cdnReady = storage === 'cdn' && !cacheDisabled && !missingProject;
    if (storage === 'cdn' && cacheDisabled) {
      reportManualAction({
        whatHappened: `cacheUrl in ${configFilepath} disables CDN loading`,
        fix: `Remove cacheUrl from ${configFilepath} to enable CDN loading, or keep the opt-out and use --storage local`,
      });
    }
    if (storage === 'cdn' && missingProject) {
      reportManualAction({
        whatHappened:
          'No project ID was provided for the General Translation CDN',
        fix: `Set projectId in ${configFilepath} or rerun with --project-id <id> before switching to CDN loading`,
      });
    }
    if (storage === 'local' && translationsDir) {
      if (usesAppLoader && buildTool && !reactSetup) {
        reportSetupResult(
          await buildTool
            .syncLoader({
              ...buildToolContext,
              translationsDir,
              keepAppSource: setup.keepAppSource,
            })
            .catch((error: unknown) => {
              throw translationFilesError(error);
            })
        );
      }
      // Vite without a frontend SDK has no framework setup, but init still leaves its source alone.
      const keepLoader =
        !usesAppLoader ||
        (setup.keepAppSource &&
          !setup.framework &&
          packageJson &&
          isPackageInstalled('vite', packageJson, false, true));
      const generatedLoader = !keepLoader && !buildTool?.ownsLoader;
      const loader = generatedLoader
        ? await createLoadTranslationsFile({
            appDirectory: cwd,
            translationsDir,
            defaultLocale: settings.defaultLocale,
            locales: resolvedLocales,
            previousTranslationsDir: configuredTranslationsDir,
          }).catch((error: unknown) => {
            throw translationFilesError(error);
          })
        : undefined;
      if (loader === 'created' || loader === 'updated') {
        session.step(`${loader} loadTranslations.js`);
      }
      if (loader === 'custom' || keepLoader) {
        const [loaderFile] = findLoadTranslationsFiles(cwd);
        if (loaderFile) {
          getLoaderUpdateActions(
            path.relative(cwd, loaderFile),
            translationsDir,
            configuredTranslationsDir,
            true
          ).forEach(reportManualAction);
        }
      }
      loaderGuidance = this.getLocalTranslationGuidance({
        generatedLoader: generatedLoader && loader !== 'custom',
        runtimeSetup,
        translationsDir,
      });
      if (loaderGuidance) logger.message(loaderGuidance);
    } else if (cdnReady && usesAppLoader && buildTool && !reactSetup) {
      // Only the application setup rewrites the initializer; a loader passed
      // to it takes precedence over CDN loading. A setup can name that loader
      // without a previous output path, which the generic step needs.
      const action = await buildTool.getCDNStorageAction?.(buildToolContext);
      if (action) {
        reportManualAction(action);
      } else if (
        action === undefined &&
        configuredTranslationsDir !== undefined
      ) {
        reportManualAction({
          whatHappened: `Translations now load from the CDN, but ${buildTool.initializer} may still receive the local loader for ${configuredTranslationsDir}`,
          fix: `Remove the loadTranslations option and its import from the ${buildTool.initializer}() call so translations load from the CDN`,
        });
      }
    } else if (
      cdnReady &&
      usesAppLoader &&
      !buildTool &&
      configuredTranslationsDir !== undefined
    ) {
      // gt-next uses a loadTranslations file whenever one exists, and a
      // loader passed to GTProvider takes precedence over the CDN. Name every
      // one: deleting only the first makes gt-next fall back to the next.
      const loaders = findLoadTranslationsFiles(cwd).map((loader) =>
        path.relative(cwd, loader)
      );
      if (loaders.length > 0) {
        const loaderFiles = loaders.join(', ');
        const [them, loads] =
          loaders.length === 1 ? ['it', 'loads'] : ['them', 'load'];
        reportManualAction({
          whatHappened: `Translations now load from the CDN, but ${loaderFiles} still ${loads} them from ${configuredTranslationsDir}`,
          fix: `Delete ${loaderFiles}, and remove ${them} from your GT setup if you pass ${them} there, so translations load from the CDN`,
        });
      }
    }
    // A retry no longer has files.gt.output to identify the old loader.
    if (configUpdate.clearGtOutput) {
      const remove = cdnReady
        ? 'Remove'
        : 'Once a project ID is set and CDN loading is enabled, remove';
      for (const runtime of this.initializerRuntimes(runtimeSetup)) {
        reportManualAction({
          whatHappened: `${runtime} may still receive a local loader for ${configuredOutput} that takes precedence over the CDN`,
          fix: `${remove} the loadTranslations option from initializeGT() or initializeGTSPA() so ${runtime} loads translations from the CDN`,
        });
      }
    }

    // After the install above, so a library it adds is found.
    const configChange = await applySetupConfig(configFilepath, {
      ...configUpdate,
      schema: configSchemaReference(
        configFilepath,
        reactSetup?.install ?? this.library
      ),
    });
    if (configChange !== 'unchanged') {
      session.step(`${configChange} ${configFilepath}`);
    }

    logger.success(
      `Edit ${chalk.cyan(
        configFilepath
      )} to customize your translation setup. Docs: https://generaltranslation.com/docs/cli/reference/config`
    );

    if (reactSetup && buildTool) {
      reportSetupResult(await buildTool.apply(buildToolContext));
    }

    if (installGT && packageManager) {
      await installWithProgress(session, 'gt', packageManager, true);
    }

    if (project) {
      await withCredentialsError(() =>
        provisionDevelopmentCredentials(session, project, settings, cwd)
      );
    }
    const cdnUsesEnvProjectId =
      storage === 'cdn' && !projectId && runtimeProjectId !== undefined;
    if (
      (credentialsSet || project || cdnUsesEnvProjectId) &&
      !reactSetup &&
      buildTool?.checkCredentialsPlugin
    ) {
      const runtimes = usesAppLoader
        ? ([Libraries.GT_REACT] as const)
        : this.initializerRuntimes(runtimeSetup);
      for (const runtime of runtimes) {
        reportSetupResult(await buildTool.checkCredentialsPlugin(cwd, runtime));
      }
    }
    if (project) {
      const guidance = manualCredentialsGuidance(envFramework);
      if (guidance) reportManualAction(guidance);
      logger.message(productionRuntimeKeyGuidance(settings.dashboardUrl));
    }

    if (!reactSetup)
      return !usesAppLoader && loaderGuidance ? [loaderGuidance] : undefined;
    // The React setup configures the app entry but never marks content for
    // translation, so what is left is reported as next steps.
    const devPackageManager =
      packageManager ??
      (await getPackageManager(cwd, options.packageManager, true).catch(
        () => undefined
      ));
    const scripts = asRecord(reactSetup.packageJson.scripts);
    return getInitNextSteps({
      framework: reactSetup.framework,
      configuredAppEntry:
        reactSetup.framework === 'next-app' || buildTool !== undefined,
      docsUrl: getSetupDocsUrl(reactSetup.framework),
      locales: resolvedLocales,
      configFilepath,
      translationsDir: storage === 'local' ? translationsDir : undefined,
      devCommand:
        typeof scripts?.dev === 'string'
          ? `${devPackageManager?.runScriptCommand ?? 'npm run'} dev`
          : undefined,
    });
  }
}
