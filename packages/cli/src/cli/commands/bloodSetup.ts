import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Command } from 'commander';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { chooseLocales } from '../../blood/generate/distribution.js';
import { literal } from '../../blood/generate/render.js';
import { generateSettings } from '../../config/generateSettings.js';
import { logger } from '../../console/logger.js';
import { promptConfirm } from '../../console/logging.js';
import { parseConfig } from '../../fs/config/loadConfig.js';
import {
  applySetupConfig,
  mergeSetupConfig,
} from '../../fs/config/setupConfig.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import type { Settings } from '../../types/index.js';
import { findFilepath } from '../../fs/findFilepath.js';
import {
  BLOOD_SDK_REVISION,
  PACKAGE_VERSION,
} from '../../generated/version.js';
import {
  type ConfigureOptions,
  displaySetupHeader,
  readSetupConfig,
  reportJsonArgumentErrors,
  runOnboarding,
  setupConfigPath,
} from '../../setup/onboarding.js';
import { getDesiredLocales } from '../../setup/userInput.js';
import { BLOOD_CONFIG_SCHEMA_URL } from '../../utils/constants.js';
import { attachDefaultLocaleFlag } from '../flags.js';

export const bloodSourceHelp =
  'Space-separated glob patterns for Blood sources, by default **/*.blood';

export function bloodCatalogError(settings: Settings) {
  const paths = settings.files.placeholderPaths;
  const locales = [settings.defaultLocale, ...settings.locales];
  const destinations = new Set(
    locales.map((locale) => resolveLocaleFiles(paths, locale).gt?.toLowerCase())
  );
  if (!paths.gt?.includes('[locale]') || destinations.size !== locales.length) {
    return {
      whatHappened: 'Blood needs a separate catalog for each locale',
      fix: 'Use distinct locale codes and set files.gt.output to a path containing [locale], such as translations/[locale].json',
    };
  }
  return undefined;
}

async function installBloodSdk() {
  const ref = BLOOD_SDK_REVISION
    ? ['--rev', BLOOD_SDK_REVISION]
    : ['--tag', `gt@${PACKAGE_VERSION}`];
  const args = [
    'pkg',
    'add',
    'github:generaltranslation/gt',
    ...ref,
    '--path',
    'packages/blood',
    '--name',
    'gt',
    '--allow-ffi',
  ];
  try {
    await promisify(execFile)('blood', args);
  } catch {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt init',
        severity: 'Error',
        whatHappened: 'Could not add the Blood SDK to package.blood',
        fix: `Check that Blood and Git are installed, then run \`blood ${args.join(' ')}\` to see the package manager error`,
      })
    );
  }
}

export function attachBloodFlags(command: Command) {
  return attachDefaultLocaleFlag(command)
    .option(
      '-c, --config <path>',
      'Path to the GT config file, by default gt.config.json',
      findFilepath(['gt.config.json'])
    )
    .option('--src <paths...>', bloodSourceHelp);
}

export function registerBloodSetup(
  program: Command,
  mode: 'install' | 'init' | 'configure'
) {
  const command = mode === 'install' ? 'init' : mode;
  const setup = attachBloodFlags(program.command(command));
  if (command === 'init') {
    setup.option(
      '--allow-ffi',
      'Install the Blood SDK if missing and allow native ICU calls'
    );
  }
  reportJsonArgumentErrors(setup)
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
    .action((options: ConfigureOptions & { allowFfi?: boolean }) =>
      runOnboarding(command, options, async (session) => {
        displaySetupHeader(session, 'Configuring Blood translations...');
        session.defaults = true;
        const config = setupConfigPath(options);
        const existing = parseConfig(readSetupConfig(config), config);
        if (mode === 'install') {
          const consent = await session.answer('--allow-ffi', {
            explicit: options.allowFfi,
            hint: 'The Blood SDK needs permission to call native ICU functions',
            ask: () =>
              promptConfirm({
                message:
                  'Install the Blood SDK from generaltranslation/gt and allow native ICU calls (--allow-ffi)?',
                defaultValue: false,
              }),
          });
          if (consent === false) {
            throw new Error(
              createDiagnosticMessage({
                source: 'gt init',
                whatHappened: 'Blood SDK installation declined',
                reassurance: 'No project files were changed',
              })
            );
          }
        }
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
        const issue = bloodCatalogError(settings);
        if (issue) session.reject(createDiagnosticMessage(issue));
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
        if (mode === 'install') {
          await installBloodSdk();
          const installed = 'Installed the Blood SDK';
          session.step(installed);
          logger.info(installed);
        }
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
