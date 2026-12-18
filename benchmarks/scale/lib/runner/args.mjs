import { parseArgs } from 'node:util';

export const USAGE = `Usage: node benchmarks/scale/run.mjs [options]

  --profile <small|medium|large>  App profile (default: medium)
  --base <ref>                    Base git ref (default: origin/samsara)
  --head <ref>                    Head git ref, or "." / WORKTREE for the
                                  current checkout as-is (default: HEAD)
  --seed <n>                      Generator seed (default: 1)
  --set <key=value>               Profile override, repeatable
  --work-dir <dir>                Worktrees, tarballs, apps, logs
                                  (default: benchmarks/scale/.work)
  --out <dir>                     Results directory
                                  (default: benchmarks/scale/results)
  --requests <n>                  Measured requests per scenario and side
                                  (default: 200)
  --warmup <n>                    Warm-up requests per scenario and side
                                  (default: 30)
  --build-runs <n>                next build runs per side (default: 1)
  --routes <k=path,...>           Override manifest routes (heavyDynamic,
                                  heavyStatic, light)
  --exact-base                    Compare --base itself instead of its merge
                                  base with --head
  --base-gt-config <json>         withGTConfig() options for the base app,
                                  as a JSON object
  --head-gt-config <json>         withGTConfig() options for the head app
  --skip-build-packages           Pack existing dist/ without turbo build
  --cleanup                       Remove the git worktrees afterwards
`;

function positiveInt(name, value, min) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min) {
    throw new Error(`--${name} must be an integer >= ${min}, got "${value}".`);
  }
  return number;
}

function parseRoutes(value) {
  if (!value) return {};
  const routes = {};
  for (const pair of value.split(',')) {
    const index = pair.indexOf('=');
    const key = pair.slice(0, index);
    const path = pair.slice(index + 1);
    if (!['heavyDynamic', 'heavyStatic', 'light'].includes(key)) {
      throw new Error(
        `--routes key must be heavyDynamic, heavyStatic or light, got "${key}".`
      );
    }
    if (!/^\/(?:[^/?#]+(?:\/[^/?#]+)*)?$/.test(path)) {
      throw new Error(
        `--routes ${key} must be a page path like "/a/b", with no trailing slash, query or hash, got "${path}".`
      );
    }
    routes[key] = path;
  }
  return routes;
}

function parseGTConfig(name, value) {
  if (value === undefined) return undefined;
  let options;
  try {
    options = JSON.parse(value);
  } catch (error) {
    throw new Error(`--${name} must be JSON: ${error.message}`);
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error(`--${name} must be a JSON object, got "${value}".`);
  }
  return options;
}

export function parseRunnerArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      profile: { type: 'string', default: 'medium' },
      base: { type: 'string', default: 'origin/samsara' },
      head: { type: 'string', default: 'HEAD' },
      seed: { type: 'string', default: '1' },
      set: { type: 'string', multiple: true, default: [] },
      'work-dir': { type: 'string', default: 'benchmarks/scale/.work' },
      out: { type: 'string', default: 'benchmarks/scale/results' },
      requests: { type: 'string', default: '200' },
      warmup: { type: 'string', default: '30' },
      'build-runs': { type: 'string', default: '1' },
      routes: { type: 'string' },
      'exact-base': { type: 'boolean', default: false },
      'base-gt-config': { type: 'string' },
      'head-gt-config': { type: 'string' },
      'skip-build-packages': { type: 'boolean', default: false },
      cleanup: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  return {
    help: values.help,
    profile: values.profile,
    base: values.base,
    head: values.head,
    seed: positiveInt('seed', values.seed, 0),
    set: values.set,
    workDir: values['work-dir'],
    out: values.out,
    requests: positiveInt('requests', values.requests, 1),
    warmup: positiveInt('warmup', values.warmup, 0),
    buildRuns: positiveInt('build-runs', values['build-runs'], 1),
    routes: parseRoutes(values.routes),
    exactBase: values['exact-base'],
    gtConfig: {
      base: parseGTConfig('base-gt-config', values['base-gt-config']),
      head: parseGTConfig('head-gt-config', values['head-gt-config']),
    },
    skipBuildPackages: values['skip-build-packages'],
    cleanup: values.cleanup,
  };
}
