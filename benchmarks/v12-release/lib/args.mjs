import { parseArgs } from 'node:util';
import { generateCliCodebase } from './generators.mjs';

const POSITIVE_INT_RE = /^[1-9]\d*$/;

export function parsePositiveInt(raw, flagName) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!POSITIVE_INT_RE.test(s)) {
    throw new Error(
      `Invalid --${flagName} value "${raw}". Expected a positive whole number (>= 1).`
    );
  }
  return Number(s);
}

export function parseCliSizes(raw, { validateFixture = true } = {}) {
  const parts = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error(
      'Invalid --cli-sizes value. Provide at least one positive integer file count.'
    );
  }
  const sizes = parts.map((part) => parsePositiveInt(part, 'cli-sizes'));
  if (validateFixture) {
    for (const size of sizes) {
      const gen = generateCliCodebase('v12', size);
      if (!gen.editableFile) {
        throw new Error(
          `Invalid --cli-sizes entry ${size}: generated codebase has no editable <h2> panel. Use a larger file count (e.g. >= 10).`
        );
      }
    }
  }
  return sizes;
}

export function parseRunnerArgs(argv, validTrackNames) {
  const { values } = parseArgs({
    args: argv,
    options: {
      only: { type: 'string' },
      stable: { type: 'string' },
      'stable-compiler': { type: 'string' },
      'stable-cli': { type: 'string' },
      v12: { type: 'string' },
      'v12-compiler': { type: 'string' },
      'v12-cli': { type: 'string' },
      rounds: { type: 'string', default: '6' },
      'browser-rounds': { type: 'string', default: '8' },
      'cli-rounds': { type: 'string', default: '5' },
      'cli-sizes': { type: 'string', default: '1500,6000' },
      'no-browser': { type: 'boolean', default: false },
      'work-dir': { type: 'string' },
      out: { type: 'string' },
    },
  });

  const selectedNames = values.only
    ? values.only
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [...validTrackNames];

  if (selectedNames.length === 0) {
    throw new Error(
      `No tracks selected via --only. Valid tracks: ${validTrackNames.join(', ')}`
    );
  }

  for (const name of selectedNames) {
    if (!validTrackNames.includes(name)) {
      throw new Error(
        `Unknown track "${name}". Valid tracks: ${validTrackNames.join(', ')}`
      );
    }
  }

  const rounds = parsePositiveInt(values.rounds, 'rounds');
  const browserRounds = parsePositiveInt(
    values['browser-rounds'],
    'browser-rounds'
  );
  const cliRounds = parsePositiveInt(values['cli-rounds'], 'cli-rounds');
  const cliSizes = parseCliSizes(values['cli-sizes'], {
    validateFixture: selectedNames.includes('cli'),
  });

  return {
    selectedNames,
    stableVersion: values.stable,
    stableCompilerVersion: values['stable-compiler'],
    stableCliVersion: values['stable-cli'],
    v12Version: values.v12,
    v12CompilerVersion: values['v12-compiler'],
    v12CliVersion: values['v12-cli'],
    rounds,
    browserRounds,
    cliRounds,
    cliSizes,
    noBrowser: values['no-browser'],
    workDir: values['work-dir'],
    out: values.out,
  };
}
