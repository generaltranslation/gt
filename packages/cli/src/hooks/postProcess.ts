import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import chalk from 'chalk';
import { logger } from '../console/logger.js';
import { globeBanner } from '../console/globe/banner.js';

export type Formatter = 'prettier' | 'biome' | 'eslint';

type FormatterModules = {
  prettier: typeof import('prettier');
  eslint: typeof import('eslint');
};

/** Finds the project's own copy, which a CLI installed outside the project cannot import by name. */
function resolveFromProject(name: keyof FormatterModules): string | undefined {
  try {
    return createRequire(path.join(process.cwd(), 'package.json')).resolve(
      name
    );
  } catch {
    return undefined;
  }
}

async function importFromProject<Name extends keyof FormatterModules>(
  name: Name
): Promise<FormatterModules[Name] | undefined> {
  const file = resolveFromProject(name);
  if (!file) return undefined;
  const loaded = await import(pathToFileURL(file).href);
  // createRequire resolves the CommonJS build, which import() puts on default.
  return loaded.default ?? loaded;
}

const importPrettier = async () =>
  (await importFromProject('prettier')) ?? (await import('prettier'));
const importESLint = async () =>
  (await importFromProject('eslint')) ?? (await import('eslint'));

export async function detectFormatter(): Promise<Formatter | null> {
  // A formatter the project installed outranks a copy only the CLI can see.
  if (resolveFromProject('prettier')) return 'prettier';
  if (resolveFromProject('eslint')) return 'eslint';

  // Try Prettier
  try {
    await import('prettier');
    return 'prettier';
  } catch {
    // Prettier is optional.
  }

  // Try ESLint
  try {
    await import('eslint');
    return 'eslint';
  } catch {
    // ESLint is optional.
  }

  // Try Biome
  try {
    return await new Promise<Formatter | null>((resolve) => {
      const child = spawn('npx', ['@biomejs/biome', '--version'], {
        stdio: 'ignore',
      });

      child.on('error', () => {
        resolve(null);
      });

      child.on('close', (code: number) => {
        if (code === 0) {
          resolve('biome');
        } else {
          resolve(null);
        }
      });
    });
  } catch {
    // Biome is optional.
  }

  return null;
}

export async function formatFiles(
  filesUpdated: string[],
  formatter?: Formatter
): Promise<void> {
  if (filesUpdated.length === 0) return;

  try {
    const detectedFormatter = formatter || (await detectFormatter());

    if (!detectedFormatter) {
      logger.warn(chalk.yellow('No supported formatter detected'));
      return;
    }

    if (detectedFormatter === 'prettier') {
      logger.message(chalk.dim('Cleaning up with prettier...'));
      const prettier = await importPrettier();
      for (const file of filesUpdated) {
        const config = await prettier.resolveConfig(file);
        const content = await fs.promises.readFile(file, 'utf-8');
        const formatted = await prettier.format(content, {
          ...config,
          filepath: file,
        });
        await fs.promises.writeFile(file, formatted);
      }
      return;
    }

    if (detectedFormatter === 'biome') {
      logger.message(chalk.dim('Cleaning up with biome...'));
      // Biome writes to the terminal directly, so the banner must land first.
      await globeBanner.settle();
      try {
        await new Promise<void>((resolve) => {
          const args = [
            '@biomejs/biome',
            'format',
            '--write',
            ...filesUpdated.map((file) => file),
          ];

          // Formatter output is diagnostics; keep stdout free for commands' data.
          const child = spawn('npx', args, {
            stdio: ['ignore', process.stderr, 'inherit'],
          });

          child.on('error', (error: Error) => {
            logger.warn(
              chalk.yellow('Biome formatting failed: ' + error.message)
            );
            resolve();
          });

          child.on('close', (code: number) => {
            if (code !== 0) {
              logger.warn(
                chalk.yellow(`Biome formatting failed with exit code ${code}`)
              );
            }
            resolve();
          });
        });
      } catch (error) {
        logger.warn(chalk.yellow('Biome formatting failed: ' + String(error)));
      }
      return;
    }

    if (detectedFormatter === 'eslint') {
      logger.message(chalk.dim('Cleaning up with eslint...'));
      const { ESLint } = await importESLint();
      const eslint = new ESLint({
        fix: true,
        overrideConfigFile: undefined, // Will use project's .eslintrc
      });
      for (const file of filesUpdated) {
        const results = await eslint.lintFiles([file]);
        await ESLint.outputFixes(results);
      }
      return;
    }
  } catch (e) {
    logger.warn(chalk.yellow('Unable to run code formatter: ' + String(e)));
  }
}
