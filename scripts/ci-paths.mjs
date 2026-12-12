import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const buildInputs = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'tsdown.preset.mts',
  'turbo.json',
  'scripts/clean.sh',
  '.nvmrc',
  'mise.toml',
  'rust-toolchain.toml',
]);

function isDocumentation(file) {
  return (
    /^(?:docs\/|\.changeset\/)?[^/]+\.md$/.test(file) ||
    (file.startsWith('docs/en-US/') &&
      (file.endsWith('.mdx') || file.endsWith('/meta.json')))
  );
}

export function selectJobs(files) {
  const touches = (...paths) =>
    files.some((file) =>
      paths.some((path) =>
        path.endsWith('/') ? file.startsWith(path) : file === path
      )
    );
  const shared = touches('.github/actions/setup-pnpm/', 'scripts/ci-paths.mjs');
  const matrix = shared || touches('.github/workflows/ci.yml');
  const packages =
    touches('packages/') || files.some((file) => buildInputs.has(file));
  return {
    docsOnly: files.length > 0 && files.every(isDocumentation),
    next:
      matrix ||
      touches(
        'packages/next/',
        'tests/apps/next/',
        'scripts/ci-build-js.sh',
        '.github/actions/setup-rust/',
        '.github/actions/restore-packages/'
      ),
    vue: matrix || touches('packages/vue/', 'packages/vue-extractor/'),
    cli:
      matrix ||
      touches(
        'packages/cli/',
        'packages/auth/',
        'packages/python-extractor/',
        'packages/vue-extractor/',
        'packages/svelte-extractor/',
        'packages/paraglide-js/',
        'tests/apps/cli-test-app/',
        'tests/apps/cli-vue-binary-test/',
        'tests/apps/cli-paraglide-binary-test/'
      ),
    size:
      matrix ||
      packages ||
      touches(
        '.size-limit.cjs',
        'scripts/size-report.mjs',
        'scripts/ci-build-js.sh'
      ),
    runtime:
      shared ||
      packages ||
      touches(
        'benchmarks/runtime/',
        '.github/workflows/runtime-benchmarks.yml'
      ),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', process.argv[2], '--'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
    .split('\0')
    .filter(Boolean);
  for (const [job, selected] of Object.entries(selectJobs(files))) {
    process.stdout.write(`${job}=${selected}\n`);
  }
}
