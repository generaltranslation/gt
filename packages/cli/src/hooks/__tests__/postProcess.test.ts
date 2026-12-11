import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatFiles } from '../postProcess.js';

vi.mock('../../console/logger.js', () => ({
  logger: { message: vi.fn(), warn: vi.fn() },
}));

const projectFormatters = {
  prettier: `
    exports.resolveConfig = async () => null;
    exports.format = async (content) => '// project prettier\\n' + content;
  `,
  eslint: `
    const fs = require('node:fs');
    exports.ESLint = class ESLint {
      async lintFiles(files) {
        return files;
      }
      static async outputFixes(files) {
        for (const file of files) {
          fs.writeFileSync(file, '// project eslint\\n' + fs.readFileSync(file, 'utf8'));
        }
      }
    };
  `,
};

describe('formatFiles', () => {
  let projectRoot: string | undefined;

  afterEach(() => {
    vi.restoreAllMocks();
    if (projectRoot) fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it.each(['prettier', 'eslint'] as const)(
    "picks the project's own %s over a formatter only the CLI can see, and formats with it",
    async (formatter) => {
      projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-format-'));
      const packageRoot = path.join(projectRoot, 'node_modules', formatter);
      fs.mkdirSync(packageRoot, { recursive: true });
      fs.writeFileSync(
        path.join(packageRoot, 'package.json'),
        JSON.stringify({ name: formatter, main: 'index.js' })
      );
      fs.writeFileSync(
        path.join(packageRoot, 'index.js'),
        projectFormatters[formatter]
      );
      const file = path.join(projectRoot, 'page.js');
      fs.writeFileSync(file, 'const a = 1;\n');
      vi.spyOn(process, 'cwd').mockReturnValue(projectRoot);

      await formatFiles([file]);

      expect(fs.readFileSync(file, 'utf8')).toBe(
        `// project ${formatter}\nconst a = 1;\n`
      );
    }
  );
});
