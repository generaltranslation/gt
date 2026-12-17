import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';

const run = promisify(execFile);

// Git's -z status records have one path, or two for a rename or copy, newest first.
export function previousPaths(records: string) {
  const paths = new Map<string, string | null>();
  const fields = records.split('\0');
  for (let i = 0; i < fields.length - 1; ) {
    const status = fields[i++][0];
    const from = fields[i++];
    const to = status === 'R' || status === 'C' ? fields[i++] : from;
    if (!paths.has(to) && ['A', 'C', 'R'].includes(status)) {
      paths.set(to, status === 'R' ? from : null);
    }
  }
  return paths;
}

export async function readPreviousPaths() {
  const flags = [
    '--relative',
    '--name-status',
    '-z',
    '--find-renames',
    '--no-ext-diff',
    '--no-textconv',
  ];
  const options = {
    windowsHide: true,
    timeout: 5000,
    maxBuffer: 4 * 1024 * 1024,
  };
  try {
    const [working, history] = await Promise.all([
      run('git', ['diff', 'HEAD', ...flags, '--'], options),
      run(
        'git',
        ['log', '-n', '50', '--first-parent', '--format=', ...flags, '--'],
        options
      ),
    ]);
    return previousPaths(working.stdout + history.stdout);
  } catch (error) {
    const code =
      error instanceof Error && 'code' in error ? error.code : undefined;
    if (code !== 'ENOENT' && code !== 128) {
      logger.warn(
        createDiagnosticMessage({
          whatHappened: 'Git rename history is unavailable',
          why: 'Git could not list recent file changes',
          fix: 'Check that Git can read this checkout. Translation reuse will rely on matching filenames',
        })
      );
    }
    return new Map<string, string | null>();
  }
}
