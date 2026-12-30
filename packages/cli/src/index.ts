import { BaseCLI } from './cli/base.js';
import { NextCLI } from './cli/next.js';
import { ReactCLI } from './cli/react.js';
import { BloodCLI } from './cli/blood.js';
import { PythonCLI } from './cli/python.js';
import { determineLibraryForCLI } from './fs/determineFramework/index.js';
import { Command } from 'commander';
import { NodeCLI } from './cli/node.js';
import { Libraries, isPythonLibrary } from './types/libraries.js';
import { VueCLI } from './cli/vue.js';
import { SvelteCLI } from './cli/svelte.js';
import { logger } from './console/logger.js';
import { registerVersionOption } from './cli/version.js';

export * from './types/index.js';

export function main(program: Command) {
  program.name('gt');
  registerVersionOption(program);

  // Framework detection can log before the command is known, so keep startup
  // diagnostics off stdout; the first BaseCLI preAction hook then selects the
  // command's own routing.
  logger.setConsoleOutput('stderr');
  const { library, additionalModules, directlyDeclaresVue } =
    determineLibraryForCLI();
  let cli: BaseCLI;
  if (library === Libraries.GT_NEXT) {
    cli = new NextCLI(program, library, additionalModules);
  } else if (
    library === Libraries.GT_REACT ||
    library === Libraries.GT_REACT_NATIVE ||
    library === Libraries.GT_TANSTACK_START
  ) {
    cli = new ReactCLI(program, library, additionalModules);
  } else if (library === Libraries.GT_NODE || library === Libraries.GT_I18N) {
    cli = new NodeCLI(program, library, additionalModules);
  } else if (library === Libraries.GT_SVELTE) {
    cli = new SvelteCLI(program, additionalModules);
  } else if (library === Libraries.GT_VUE) {
    cli = new VueCLI(program, additionalModules);
  } else if (library === Libraries.GT_BLOOD) {
    cli = new BloodCLI(program, library, additionalModules);
  } else if (isPythonLibrary(library)) {
    cli = new PythonCLI(program, library, additionalModules);
  } else if (
    directlyDeclaresVue &&
    (library === 'next-intl' || library === 'i18next')
  ) {
    cli = new VueCLI(program, additionalModules, library);
  } else {
    cli = new BaseCLI(program, library, additionalModules);
  }
  cli.init();
  cli.execute();
}

export { BaseCLI };
