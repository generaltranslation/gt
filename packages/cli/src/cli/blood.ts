import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { Option } from 'commander';
import { watchBlood } from '../blood/generate/watch.js';
import { compileBlood } from '../blood/generate/compile.js';
import { resolveLocaleFiles } from '../fs/config/parseFilesConfig.js';
import { logErrorAndExit } from '../console/logging.js';
import type { GenerateSettingsInput } from '../config/generateSettings.js';
import { logger } from '../console/logger.js';
import {
  attachBloodFlags,
  bloodSourceHelp,
  registerBloodSetup,
} from './commands/bloodSetup.js';
import type { Settings } from '../types/index.js';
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
    attachBloodFlags(this.program.command('blood'))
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
    return bloodSourceHelp;
  }

  protected override setupInitCommand() {
    registerBloodSetup(this.program, 'init');
  }

  protected override setupConfigureCommand() {
    registerBloodSetup(this.program, 'configure');
  }

  protected override async finalizeDownloadedTranslations(settings: Settings) {
    await super.finalizeDownloadedTranslations(settings);
    if (!process.exitCode && !('dryRun' in settings && settings.dryRun)) {
      await compileBlood(settings);
    }
  }
}
