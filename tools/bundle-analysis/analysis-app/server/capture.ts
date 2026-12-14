import { execFileSync } from 'node:child_process';
import { realpathSync, writeFileSync } from 'node:fs';
import {
  analyzeExample,
  buildEnvironment,
  DEFAULT_SETTINGS,
} from './builder.ts';
import { commandError } from './diagnostic.ts';
import { examples } from './examples.ts';
import { snapshotBundle, validateSnapshot } from './snapshot.ts';
import { packagesDir, readWorkspacePackages } from './workspace.ts';

const output = process.argv[2];
if (!output)
  throw await commandError(
    'The snapshot command needs an output file',
    'Run pnpm --filter gt-bundle-analysis run snapshot <output.json>'
  );
// In CI the harness stays on the PR merge while packages points at the revision being measured.
const root = realpathSync(packagesDir);
const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
  encoding: 'utf8',
}).trim();
const packages = readWorkspacePackages(root);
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
