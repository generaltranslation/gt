import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

type ExecFileError = Error & {
  code?: number;
  stdout?: string;
};

/**
 * Returns a unified diff using the system's git, comparing two paths even if not in a repo.
 * Uses `git diff --no-index` so neither path needs to be tracked by git.
 *
 * Exit codes: 0 (no changes), 1 (changes), >1 (error). We treat 0/1 as success.
 * Throws if git is unavailable or another error occurs.
 */
export async function getGitUnifiedDiff(
  oldPath: string,
  newPath: string
): Promise<string> {
  try {
    const res = await execFileAsync(
      'git',
      [
        'diff',
        '--no-index',
        '--text',
        '--unified=3',
        '--no-color',
        '--',
        oldPath,
        newPath,
      ],
      {
        windowsHide: true,
        // The diff of a large translation file exceeds Node's 1 MiB default.
        maxBuffer: 256 * 1024 * 1024,
      }
    );
    return res.stdout || '';
  } catch (error: unknown) {
    // Exit code 1 means differences found; stdout contains the diff
    const execError = error as ExecFileError;
    if (execError.code === 1 && typeof execError.stdout === 'string') {
      return execError.stdout;
    }
    throw error;
  }
}
