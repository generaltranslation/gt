import fs from 'node:fs';
import path from 'node:path';
import { type Command, Option } from 'commander';
import { gtConfigFilePaths } from 'generaltranslation/config-schema';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import {
  defaultConditionNames,
  GT_PARSING_FLAGS_DEFAULT,
} from '../../config/defaults.js';
import { DEFAULT_SRC_PATTERNS } from '../../config/generateSettings.js';
import { resolveConfig } from '../../config/resolveConfig.js';
import { logErrorAndExit } from '../../console/logging.js';
import {
  createManifest,
  manifestFormat,
} from '../../extraction/manifest/createManifest.js';
import { findSources } from '../../extraction/manifest/scope.js';
import { loadConfig, withJsonExtension } from '../../fs/config/loadConfig.js';
import { stringifyJson } from '../../fs/stringifyJson.js';
import { writeAtomically } from '../../fs/writeAtomically.js';

type Options = {
  output?: string;
  config?: string;
};

function manifestConfig(input: string | undefined) {
  if (!input)
    return {
      project: process.cwd(),
      config: resolveConfig(process.cwd())?.config,
    };
  const file = path.resolve(withJsonExtension(input));
  // Config files in GT's hidden directories describe the enclosing project.
  const nested = gtConfigFilePaths.some(
    (name) =>
      name.includes('/') && file.endsWith(path.sep + path.normalize(name))
  );
  const dir = path.dirname(file);
  return {
    project: fs.realpathSync(nested ? path.dirname(dir) : dir),
    config: loadConfig(file),
  };
}

function saveManifest(output: string, text: string) {
  if (fs.existsSync(output)) {
    let previous;
    try {
      previous = JSON.parse(fs.readFileSync(output, 'utf8'));
    } catch {
      // Never replace arbitrary input, including malformed JSON.
    }
    if (previous?.format !== manifestFormat || !Array.isArray(previous.files)) {
      throw new Error(
        createDiagnosticMessage({
          whatHappened: 'The output file is not an extraction manifest',
          details: output,
          fix: 'Choose a new file with --output',
        })
      );
    }
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  writeAtomically(output, text);
}

export function registerExtract(program: Command) {
  program
    .command('extract [paths...]')
    .description(
      'Extract per-file translation hashes and source spans from JavaScript and TypeScript without updating locales (experimental)'
    )
    .addOption(
      new Option('--format <format>', 'Choose the extraction output format')
        .choices(['manifest'])
        .default('manifest')
    )
    .option(
      '-c, --config <path>',
      'Read source and parsing options from a GT config file'
    )
    .option(
      '-o, --output <path>',
      'Write JSON to a manifest file, or - for stdout (default)'
    )
    .addHelpText(
      'after',
      '\nPass files, directories or quoted globs. Defaults to config src or the GT source patterns.\nIncomplete results include diagnostics and exit with status 1.\nExample: gt extract -o .gt/manifest.json'
    )
    .action(async (paths: string[], options: Options) => {
      try {
        const { project, config } = manifestConfig(options.config);
        if (config?.files?.gt?.parsingFlags?.autoderive) {
          throw new Error(
            createDiagnosticMessage({
              whatHappened: 'gt extract does not support autoderive',
              fix: 'Set files.gt.parsingFlags.autoderive to false and use explicit derive calls where needed',
            })
          );
        }
        const selection = findSources(
          project,
          paths.length ? paths : (config?.src ?? DEFAULT_SRC_PATTERNS),
          paths.length > 0
        );
        const manifest = await createManifest(
          selection,
          {
            conditionNames:
              config?.parsingOptions?.conditionNames ?? defaultConditionNames(),
          },
          { ...GT_PARSING_FLAGS_DEFAULT, ...config?.files?.gt?.parsingFlags }
        );
        const text = stringifyJson(manifest);
        if (options.output && options.output !== '-')
          saveManifest(options.output, text);
        else process.stdout.write(text);
        if (manifest.incomplete) {
          process.stderr.write(
            createDiagnosticMessage({
              source: 'gt',
              severity: 'Warning',
              whatHappened: 'Some translation readers could not be verified',
              fix: 'Check file diagnostics in the extraction manifest before using it',
            }) + '\n'
          );
          process.exitCode = 1;
        }
      } catch (error) {
        logErrorAndExit(
          createDiagnosticMessage({
            source: 'gt',
            severity: 'Error',
            whatHappened: 'Could not extract the translation manifest',
            details: formatDiagnosticErrorDetails(error),
          })
        );
      }
    });
}
