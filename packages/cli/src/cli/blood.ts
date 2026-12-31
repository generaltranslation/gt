import path from 'node:path';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { Option, type Command } from 'commander';
import { watchBlood } from '../blood/generate/watch.js';
import { literal } from '../blood/generate/render.js';
import { compileBlood } from '../blood/generate/compile.js';
import { chooseLocales } from '../blood/generate/distribution.js';
import { resolveLocaleFiles } from '../fs/config/parseFilesConfig.js';
import { logErrorAndExit } from '../console/logging.js';
import {
  generateSettings,
  type GenerateSettingsInput,
} from '../config/generateSettings.js';
import { logger } from '../console/logger.js';
import { parseConfig } from '../fs/config/loadConfig.js';
import {
  applySetupConfig,
  mergeSetupConfig,
} from '../fs/config/setupConfig.js';
import { findFilepath } from '../fs/findFilepath.js';
import {
  type ConfigureOptions,
  displaySetupHeader,
  readSetupConfig,
  runOnboarding,
  setupConfigPath,
} from '../setup/onboarding.js';
import { getDesiredLocales } from '../setup/userInput.js';
import { BLOOD_CONFIG_SCHEMA_URL } from '../utils/constants.js';
import type { Settings } from '../types/index.js';
import { attachDefaultLocaleFlag } from './flags.js';
import { InlineCLI } from './inline.js';

type BloodFlags = {
  config?: string;
  src?: string[];
  defaultLocale?: string;
  check?: boolean;
  strict?: boolean;
  watch?: boolean;
};

export class BloodCLI extends InlineCLI {
  public override init() {
    super.init();
    this.setupSetupProjectCommand();
    this.attachBloodFlags(this.program.command('blood'))
      .description(
        'Compile local GT message trees into typed Blood functions without uploading source'
      )
      .option(
        '--check',
        'Fail if gt_generated.blood is out of date without writing it'
      )
      .option(
        '--strict',
        'Require a valid translation of every message in every configured locale'
      )
      .addOption(
        new Option(
          '--watch',
          'Recompile on local source and translation changes'
        ).conflicts('check')
      )
      .action(async (flags: BloodFlags) => {
        logger.startCommand('Compiling Blood messages...');
        const settings = await this.projectSettings(flags);
        if (flags.watch) await watchBlood(settings, flags.strict);
        else await compileBlood(settings, flags);
        logger.endCommand('Done!');
      });
  }

  protected override async projectSettings(flags: GenerateSettingsInput) {
    const settings = await super.projectSettings(flags);
    const paths = settings.files.placeholderPaths;
    const locales = [settings.defaultLocale, ...settings.locales];
    const destinations = new Set(
      locales.map((locale) =>
        resolveLocaleFiles(paths, locale).gt?.toLowerCase()
      )
    );
    if (
      !paths.gt?.includes('[locale]') ||
      destinations.size !== locales.length
    ) {
      return logErrorAndExit(
        createDiagnosticMessage({
          source: 'gt blood',
          severity: 'Error',
          whatHappened: 'Blood needs a separate catalog for each locale',
          fix: 'Set files.gt.output to a path containing [locale], such as translations/[locale].json',
        })
      );
    }
    return settings;
  }

  protected override getInlineSourceHelp() {
    return 'Space-separated glob patterns for Blood sources, by default **/*.blood';
  }

  private attachBloodFlags(command: Command) {
    return attachDefaultLocaleFlag(command)
      .option(
        '-c, --config <path>',
        'Path to the GT config file, by default gt.config.json',
        findFilepath(['gt.config.json'])
      )
      .option('--src <paths...>', this.getInlineSourceHelp());
  }

  protected override setupInitCommand() {
    this.setupBloodConfigCommand('init');
  }

  protected override setupConfigureCommand() {
    this.setupBloodConfigCommand('configure');
  }

  // Blood loads local catalogs at compile time, so setup only needs the
  // locales and output path. The JS setup would install an app loader.
  private setupBloodConfigCommand(command: 'init' | 'configure') {
    this.attachBloodFlags(this.program.command(command))
      .description('Configure local translations for a Blood project')
      .option(
        '--locales <locales...>',
        'Locales to translate into, replacing the configured list'
      )
      .option(
        '--translations-dir <path>',
        'Directory for local GT translations, by default translations'
      )
      .option('--no-interactive', 'Report missing options instead of prompting')
      .option(
        '--json',
        'Write the setup result as JSON to stdout without prompting'
      )
      .action((options: ConfigureOptions) =>
        runOnboarding(command, options, async (session) => {
          displaySetupHeader(session, 'Configuring Blood translations...');
          session.defaults = true;
          const config = setupConfigPath(options);
          const existing = parseConfig(readSetupConfig(config), config);
          const locales = await getDesiredLocales(session, existing, options);
          const output = options.translationsDir
            ? path.posix.join(
                options.translationsDir.replaceAll('\\', '/'),
                '[locale].json'
              )
            : (existing.files?.gt?.output ?? 'translations/[locale].json');
          if (!output.includes('[locale]')) {
            session.reject(
              'Blood requires [locale] in files.gt.output. Set --translations-dir to choose a new output directory.'
            );
          }
          session.assertResolved();

          const update = {
            ...locales,
            schema: BLOOD_CONFIG_SCHEMA_URL,
            src: options.src,
            files: { gt: { output } },
          };
          const settings = await generateSettings({ config }, undefined, {
            resolvedConfig: mergeSetupConfig(existing, update),
          });
          try {
            chooseLocales(settings);
          } catch (error) {
            session.reject(
              createDiagnosticMessage({
                whatHappened: 'Cannot use the configured Blood locales',
                fix: `Update blood.locales in ${config}, then rerun the command`,
                details: formatDiagnosticErrorDetails(error),
              })
            );
          }
          session.assertResolved();
          const change = await applySetupConfig(config, update);
          if (change !== 'unchanged') session.step(`${change} ${config}`);
          const build =
            config === 'gt.config.json'
              ? 'gt blood'
              : `gt blood --config ${JSON.stringify(config)}`;
          const target = locales.locales?.[0];
          const switchLocale = target
            ? ` To switch languages, call t.set_locale(${literal(target)}) in that scope.`
            : '';
          const nextStep = `In main, use t"Save" inside provide { t.Intl } { ... }.${switchLocale} Run ${build}, then blood check.`;
          logger.endCommand(nextStep);
          return { outcome: 'success', nextSteps: [nextStep] };
        })
      );
  }

  protected override async finalizeDownloadedTranslations(settings: Settings) {
    await super.finalizeDownloadedTranslations(settings);
    if (!process.exitCode && !('dryRun' in settings && settings.dryRun)) {
      await compileBlood(settings);
    }
  }
}
