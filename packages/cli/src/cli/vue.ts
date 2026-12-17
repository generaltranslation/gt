import type { Command } from 'commander';
import type { SupportedLibraries, TranslateFlags } from '../types/index.js';
import { Libraries } from '../types/libraries.js';
import { displayHeader } from '../console/logging.js';
import { logger } from '../console/logger.js';
import { attachInlineTranslateFlags, attachTranslateFlags } from './flags.js';
import { InlineCLI } from './inline.js';
import {
  attachConfigureFlags,
  type ConfigureOptions,
} from '../setup/onboarding.js';

const VUE_SOURCE_HELP =
  "Space-separated list of glob patterns containing the app's Vue source code; defaults cover root SFCs and conventional Vue and Nuxt directories";

/** CLI commands for an application whose selected inline runtime is gt-vue. */
export class VueCLI extends InlineCLI {
  public constructor(
    command: Command,
    additionalModules?: SupportedLibraries[],
    fileLibrary: SupportedLibraries = Libraries.GT_VUE
  ) {
    super(command, fileLibrary, additionalModules);
  }

  public override init(): void {
    this.setupSetupProjectCommand();
    super.init();
    this.setupMigrateCommand();
  }

  /** Uses Vue-specific default source guidance on inherited inline commands. */
  protected override getInlineSourceHelp(): string {
    return VUE_SOURCE_HELP;
  }

  /** Mixed file projects still use Vue for generate and validation. */
  protected override getInlineLibrary(): typeof Libraries.GT_VUE {
    return Libraries.GT_VUE;
  }

  protected override getViteCredentialsRuntime(): typeof Libraries.GT_VUE {
    return Libraries.GT_VUE;
  }

  protected override usesAppLoader(): boolean {
    return false;
  }

  /** Configure Vue without entering the React application setup wizard. */
  protected override setupInitCommand(): void {
    attachConfigureFlags(
      this.program
        .command('init')
        .description(
          'Configure a gt-vue project for General Translation without modifying application source. Flags answer its questions; unanswered ones are asked, or listed as missing with --no-interactive'
        ),
      VUE_SOURCE_HELP
    ).action((options: ConfigureOptions) =>
      this.handleConfigureCommand(options, 'init')
    );
  }

  /** Uploads Vue inline sources with the same targeting flags as extraction. */
  protected override setupSetupProjectCommand(): void {
    attachInlineTranslateFlags(
      attachTranslateFlags(
        this.program
          .command('setup')
          .description(
            'Upload source files and setup the project for translation'
          )
      ),
      this.getInlineSourceHelp()
    ).action(async (options: TranslateFlags) => {
      displayHeader('Uploading source files and setting up project...');
      await this.handleSetupProject(options);
      logger.endCommand('Done!');
    });
  }
}
