import { expect, test } from 'vitest';
import { selectJobs } from '../ci-paths.mjs';

test.each([
  [
    ['docs/en-US/cli/meta.json', 'docs/CONTRIBUTING.md', '.changeset/fix.md'],
    ['docsOnly'],
  ],
  [
    ['README.md', 'packages/next/src/config.ts'],
    ['next', 'size', 'runtime'],
  ],
  [['packages/vue-extractor/src/index.ts'], ['vue', 'cli', 'size', 'runtime']],
  [['packages/vue/src/index.ts'], ['vue', 'size', 'runtime']],
  [['packages/cli/src/bin/main.ts'], ['cli', 'size', 'runtime']],
  [['tests/apps/cli-vue-binary-test/App.vue'], ['cli']],
  [['tests/apps/next/base/next.config.ts'], ['next']],
  [
    ['packages/core/src/index.ts', 'packages/next/README.md'],
    ['next', 'size', 'runtime'],
  ],
  [['pnpm-lock.yaml'], ['size', 'runtime']],
  [['.size-limit.cjs'], ['size']],
  [['benchmarks/runtime/run.ts'], ['runtime']],
  [
    ['.github/actions/setup-pnpm/action.yml'],
    ['next', 'vue', 'cli', 'size', 'runtime'],
  ],
  [['.github/workflows/ci.yml'], ['next', 'vue', 'cli', 'size']],
  [['scripts/ci-build-js.sh'], ['next', 'size']],
  [['.github/actions/restore-packages/action.yml'], ['next']],
  [['.github/actions/setup-rust/action.yml'], ['next']],
  [['docs/en-US/intro.mdx'], ['docsOnly']],
  [['docs/en-US/config.ts'], []],
  [['docs/scripts/validate-links.ts'], []],
  [['docs/en-US/guide.mdx', 'unknown'], []],
  [[], []],
])('selects checks for %j', (files, expected) => {
  const jobs = selectJobs(files);
  expect(Object.keys(jobs).filter((name) => jobs[name])).toEqual(expected);
});
