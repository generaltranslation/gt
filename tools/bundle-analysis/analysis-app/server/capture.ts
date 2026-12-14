import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
  analyzeExample,
  buildEnvironment,
  DEFAULT_SETTINGS,
} from './builder.ts';
import { examples } from './examples.ts';
import { snapshotBundle, validateSnapshot } from './snapshot.ts';
import { readWorkspacePackages } from './workspace.ts';

const output = process.argv[2];
if (!output) throw new Error('Pass a snapshot output path');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
const packages = readWorkspacePackages();
const bundles = examples.flatMap((example) => {
  const start = new Date();
  execFileSync('pnpm', ['run', 'build'], {
    cwd: example.dir,
    stdio: 'inherit',
    env: { ...process.env, ...buildEnvironment(DEFAULT_SETTINGS) },
  });
  const analysis = analyzeExample(
    example,
    DEFAULT_SETTINGS,
    packages,
    start,
    Date.now() - start.getTime()
  );
  if (!analysis.bundles.client?.modules.some((m) => m.gt))
    throw new Error(`No client GT attribution for ${example.id}`);
  return Object.values(analysis.bundles).map((report) =>
    snapshotBundle(example.id, report)
  );
});
writeFileSync(output, JSON.stringify(validateSnapshot({ sha, bundles })));
