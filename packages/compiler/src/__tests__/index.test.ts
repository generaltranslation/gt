import { execFileSync } from 'node:child_process';
import compilerCliParity from '../../../../test-fixtures/compiler-cli-parity.json';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import generate from '@babel/generator';
import { NodePath } from '@babel/traverse';
import * as parser from '@babel/parser';
import { build } from 'esbuild';
import type {
  TransformResult,
  UnpluginBuildContext,
  UnpluginContext,
} from 'unplugin';
import gtUnplugin, {
  esbuild,
  MISSING_GT_CONFIG_WARNING,
  rollup,
  rspack,
  vite,
  webpack,
} from '../index';
import type { GTUnpluginOptions } from '../index';
import { hashSource } from 'generaltranslation/id';
import { locate, trace } from './sourcePositions';
import { transformOf, transformWithPlugin } from './transformWithPlugin';

// These tests drive the real unplugin transform, because config loading and
// the gating between passes live in index.ts.

const AUTO_JSX_CODE = `
  import { jsx, jsxs } from 'react/jsx-runtime';
  export function App() {
    return jsxs("div", { children: ["Hello ", name] });
  }
`;

const T_COMPONENT_CODE = `
  import { jsx } from 'react/jsx-runtime';
  import { T } from 'gt-react';
  export const el = jsx(T, { children: "Hello world" });
`;

const T_NATIVE_COMPONENT_CODE = `
  import { jsx } from 'react/jsx-runtime';
  import { T } from 'gt-react-native';
  import { msg } from 'gt-i18n';
  export const label = msg('Title');
  export const el = jsx(T, { children: "Save" });
`;

const USEGT_CODE = `
  import { useGT } from 'gt-react';
  const t = useGT();
  t\`Hello world\`;
`;

const UNBOUND_TAG_CODE = `
  import { useGT } from 'gt-react';
  const gt = useGT();
  const message = t\`Hello world\`;
`;

let tempRoot: string;

beforeAll(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-compiler-'));
});

afterAll(() => {
  fs.rmSync(tempRoot, { force: true, recursive: true });
});

/** Creates a project dir, optionally holding a gt.config.json */
function createProject(gtConfig?: unknown): string {
  const cwd = fs.mkdtempSync(path.join(tempRoot, 'project-'));
  if (gtConfig !== undefined) {
    fs.writeFileSync(
      path.join(cwd, 'gt.config.json'),
      typeof gtConfig === 'string' ? gtConfig : JSON.stringify(gtConfig)
    );
  }
  return cwd;
}

const testContext = {
  addWatchFile() {},
  emitFile() {},
  getWatchFiles() {
    return [];
  },
  parse() {
    throw new Error('parse is not implemented in this test context');
  },
  warn() {},
  error(message: unknown) {
    throw new Error(String(message));
  },
} as UnpluginBuildContext & UnpluginContext;

/**
 * Creates the plugin with `cwd` as the working directory and transforms
 * `code` once per file name. Returns each output (null when untransformed)
 * and every console.warn message.
 */
async function runPlugin(
  options: GTUnpluginOptions | undefined,
  code: string,
  { cwd = createProject(), files = ['App.tsx'] } = {}
): Promise<{ outputs: (string | null)[]; warnings: unknown[] }> {
  const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const transform = transformOf(
      gtUnplugin.raw(options, { framework: 'vite' })
    );
    const outputs: (string | null)[] = [];
    for (const file of files) {
      const result: TransformResult = await transform.call(
        testContext,
        code,
        path.join(cwd, file)
      );
      outputs.push(
        !result ? null : typeof result === 'string' ? result : result.code
      );
    }
    return {
      outputs,
      warnings: warnSpy.mock.calls.map(([message]) => message),
    };
  } finally {
    cwdSpy.mockRestore();
    warnSpy.mockRestore();
  }
}

const parsingFlags = (flags: Record<string, unknown>) => ({
  files: { gt: { parsingFlags: flags } },
});
const PROJECT_SETTINGS = {
  defaultLocale: 'en',
  locales: ['en', 'es'],
  files: { gt: { output: 'src/_gt/[locale].json' } },
};

describe('gtUnplugin config loading', () => {
  it.each<
    [
      name: string,
      diskConfig: unknown,
      options: GTUnpluginOptions | undefined,
      autoJsxInjected: boolean,
    ]
  >([
    [
      'auto-loads gt.config.json from process.cwd() when gtConfig is omitted',
      parsingFlags({ enableAutoJsxInjection: true }),
      undefined,
      true,
    ],
    [
      'does not auto-load gt.config.json when gtConfig is provided',
      parsingFlags({ enableAutoJsxInjection: true }),
      { gtConfig: parsingFlags({ enableAutoJsxInjection: false }) },
      false,
    ],
    [
      'accepts a parsed gt.config.json as top-level options',
      undefined,
      {
        ...PROJECT_SETTINGS,
        _versionId: 'test-version',
        files: {
          gt: {
            output: 'src/_gt/[locale].json',
            parsingFlags: { enableAutoJsxInjection: true },
          },
        },
      },
      true,
    ],
    [
      'merges partial top-level options with the auto-loaded config',
      parsingFlags({ enableAutoJsxInjection: true }),
      {
        defaultLocale: 'en',
        files: { gt: { output: 'src/_gt/[locale].json' } },
      },
      true,
    ],
    [
      'keeps defaults when the auto-loaded config has only project settings',
      { ...PROJECT_SETTINGS, projectId: 'test-project', _versionId: 'v1' },
      undefined,
      false,
    ],
    [
      'keeps defaults when auto-loaded parsingFlags are explicitly disabled',
      parsingFlags({
        enableAutoJsxInjection: false,
        autoderive: false,
        devHotReload: { jsx: false },
      }),
      undefined,
      false,
    ],
  ])('%s', async (_name, diskConfig, options, autoJsxInjected) => {
    const { outputs, warnings } = await runPlugin(options, AUTO_JSX_CODE, {
      cwd: createProject(diskConfig),
    });
    if (autoJsxInjected) {
      expect(outputs[0]).toContain('GtInternalTranslateJsx');
    } else {
      expect(outputs[0]).toBeNull();
    }
    expect(warnings).toEqual([]);
  });

  it('warns once per plugin instance when no gt.config.json is found', async () => {
    const { warnings } = await runPlugin(undefined, AUTO_JSX_CODE, {
      files: ['One.tsx', 'Two.tsx'],
    });
    expect(warnings).toEqual([MISSING_GT_CONFIG_WARNING]);
  });

  it('warns that gt.config.json is invalid when it cannot be parsed', async () => {
    const cwd = createProject('{ invalid json');
    const { outputs, warnings } = await runPlugin(undefined, AUTO_JSX_CODE, {
      cwd,
    });
    expect(outputs).toEqual([null]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      `@generaltranslation/compiler Warning: ${path.join(cwd, 'gt.config.json')} could not be read as JSON`
    );
  });

  it('warns with the invalid keys when gt.config.json does not match the schema', async () => {
    const cwd = createProject(parsingFlags({ enableAutoJsxInjection: 'yes' }));
    const { warnings } = await runPlugin(undefined, AUTO_JSX_CODE, { cwd });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      `@generaltranslation/compiler Warning: ${path.join(cwd, 'gt.config.json')} is invalid`
    );
    expect(warnings[0]).toContain(
      'files.gt.parsingFlags.enableAutoJsxInjection: Invalid type'
    );
  });
});

/**
 * compileTimeHash must actually gate hash injection, and each flag governs
 * only its own feature: disableBuildChecks disables validation, not hashing,
 * and dev hot reload runs independently of both.
 */
describe('pass gating by plugin options', () => {
  it('injects JSX hashes without walking the file again', async () => {
    const visit = vi.spyOn(NodePath.prototype, 'visit');
    onTestFinished(() => visit.mockRestore());
    const code = `
      import { jsx } from 'react/jsx-runtime';
      const T = require('gt-react').T;
      export const el = jsx(T, { children: 'Save' });
    `;
    await transformWithPlugin({ compileTimeHash: false }, code);
    const collectionVisits = visit.mock.calls.length;
    visit.mockClear();
    const output = await transformWithPlugin({}, code);
    expect(output).toContain('_hash: "');
    expect(visit.mock.calls.length).toBe(collectionVisits);
  });

  const CODE = {
    '<T>': T_COMPONENT_CODE,
    '<T> (gt-react-native)': T_NATIVE_COMPONENT_CODE,
    'useGT()': USEGT_CODE,
    'unbound t``': UNBOUND_TAG_CODE,
  };

  it.each<
    [
      code: keyof typeof CODE,
      options: GTUnpluginOptions | undefined,
      expected: { has?: string[]; lacks?: string[] } | null,
    ]
  >([
    // Defaults: hashes injected, and the tag stays a tagged template
    ['<T>', undefined, { has: ['_hash: "'] }],
    ['useGT()', undefined, { has: ['t({ $_hash: "', '`Hello world`'] }],
    // A t without an import is not a GT tag: no rewrite, no injected import
    ['unbound t``', undefined, null],
    // compileTimeHash: false -> no injection; untouched files return null
    ['<T>', { compileTimeHash: false }, null],
    ['useGT()', { compileTimeHash: false }, null],
    ['<T>', { disableBuildChecks: true }, { has: ['_hash: "'] }],
    ['<T>', { compileTimeHash: false, disableBuildChecks: true }, null],
    ['useGT()', { compileTimeHash: false, disableBuildChecks: true }, null],
    [
      '<T>',
      { devHotReload: { jsx: false } },
      { has: ['_hash: "'], lacks: ['GtInternalRuntimeTranslate'] },
    ],
    [
      '<T>',
      { devHotReload: { jsx: true } },
      { has: ['GtInternalRuntimeTranslateJsx', '_hash: "'] },
    ],
    [
      '<T> (gt-react-native)',
      { devHotReload: { jsx: true } },
      {
        has: ['_hash: "'],
        lacks: ['GtInternalRuntimeTranslateJsx', "'gt-react'", '"gt-react"'],
      },
    ],
    [
      'useGT()',
      { devHotReload: { jsx: true } },
      { has: ['t({ $_hash: "'], lacks: ['GtInternalRuntimeTranslate'] },
    ],
  ])('%s with options %j', async (code, options, expected) => {
    const { outputs } = await runPlugin(options, CODE[code]);
    if (expected === null) {
      expect(outputs).toEqual([null]);
      return;
    }
    for (const text of expected.has ?? []) expect(outputs[0]).toContain(text);
    for (const text of expected.lacks ?? []) {
      expect(outputs[0]).not.toContain(text);
    }
  });
});

describe('source JSX', () => {
  // The same component as its JSX transform writes it and as it is written.
  const COMPILED = `
    import { jsx, jsxs } from 'react/jsx-runtime';
    import { T, Var } from 'gt-react';
    export function Journey({ from, to }) {
      return jsx(T, { context: "route", children: jsxs("p", { children: ["From ", jsx(Var, { children: from }), " to ", jsx(Var, { children: to }), "."] }) });
    }
  `;
  const SOURCE = `
    import { T, Var } from 'gt-react';
    export function Journey({ from, to }: { from: string; to: string }) {
      return (
        <T context="route">
          <p>
            From <Var>{from}</Var> to <Var>{to}</Var>.
          </p>
        </T>
      );
    }
  `;
  const hashOf = (output: string | null) =>
    /_hash(?:: |=)"([0-9a-f]+)"/.exec(output ?? '')?.[1];

  async function commonJs(source: string, importHelpers = false) {
    const ts = await import('typescript');
    return ts.transpileModule(source, {
      fileName: 'App.tsx',
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
        importHelpers,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
  }

  const namespaceCode = `import { T } from 'gt-react';
    import * as Fmt from '@generaltranslation/react-core/components';
    export const page = <T>Count <Fmt.Num>{2}</Fmt.Num></T>;`;

  it.each([
    [
      'named import',
      `import { Num } from 'gt-react';
      const T = require('gt-react').T;
      export const page = <T>Count <Num>{2}</Num></T>;`,
      false,
    ],
    ['inline __importStar', namespaceCode, false],
    ['tslib __importStar', namespaceCode, true],
  ] as const)(
    'keeps the hash after TypeScript emits CommonJS with %s',
    async (_name, code, importHelpers) => {
      const source = await runPlugin(undefined, code);
      const compiled = await runPlugin(
        undefined,
        await commonJs(code, importHelpers),
        {
          files: ['App.js'],
        }
      );
      const expected = hashSource({
        source: ['Count ', { i: 1, v: 'n' }],
        dataFormat: 'JSX',
      });
      expect(hashOf(source.outputs[0])).toBe(expected);
      expect(hashOf(compiled.outputs[0])).toBe(expected);
    }
  );

  it('leaves derived context hashing to the runtime before and after TypeScript emits CommonJS', async () => {
    const code = `import { T, derive } from 'gt-react';
      export const page = <T context={derive(verb ? 'action' : 'noun')}>Book</T>;`;
    for (const [input, file] of [
      [code, 'App.tsx'],
      [await commonJs(code), 'App.js'],
    ] as const) {
      const { outputs } = await runPlugin(undefined, input, { files: [file] });
      expect(outputs[0]).toContain('derive');
      expect(outputs[0]).not.toContain('_hash');
    }
  });

  it('rejects an unrelated derive helper in TypeScript CommonJS output', async () => {
    const code = `import { T } from 'gt-react';
      import { derive } from './other';
      export const page = <T context={derive(verb ? 'action' : 'noun')}>Book</T>;`;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    await expect(
      runPlugin(undefined, await commonJs(code), { files: ['App.js'] })
    ).rejects.toThrow('Encountered invalid library usage');
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('one derive() call in its context field')
    );
  });

  it.each([
    `import { T } from 'gt-react'; export const page = <T {...props}>Save</T>;`,
    `import * as GT from 'gt-react'; export const page = <GT.T {...props}>Save</GT.T>;`,
  ])(
    'rejects a spread before and after TypeScript emits CommonJS: %s',
    async (code) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      onTestFinished(() => error.mockRestore());
      for (const [input, file] of [
        [code, 'App.tsx'],
        [await commonJs(code), 'App.js'],
      ] as const) {
        error.mockClear();
        await expect(
          runPlugin(undefined, input, { files: [file] })
        ).rejects.toThrow('Encountered invalid library usage');
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining('<T> cannot take a spread attribute')
        );
      }
    }
  );

  it('writes the hash of a <T> onto its JSX, and leaves the JSX and the types as they were', async () => {
    const compiled = await runPlugin(undefined, COMPILED);
    const source = await runPlugin(undefined, SOURCE);

    expect(hashOf(source.outputs[0])).toBe(hashOf(compiled.outputs[0]));
    expect(hashOf(source.outputs[0])).toMatch(/^[0-9a-f]{16}$/);
    expect(source.outputs[0]).toContain('<T context="route" _hash="');
    expect(source.outputs[0]).toContain(
      'From <Var>{from}</Var> to <Var>{to}</Var>.'
    );
    expect(source.outputs[0]).toMatch(/from: string;\s*to: string/);
    expect(source.outputs[0]).not.toContain('react/jsx-runtime');
  });

  it.each([
    ['a fragment', `<T><>Hello <b>world</b></></T>`],
    [
      'an entity and a line break',
      `<T>Fish &amp; chips{" "}\n        today</T>`,
    ],
    [
      'a branch component',
      `<T><Plural n={count} one={<>one file</>}>many files</Plural></T>`,
    ],
    ['a self-closing child and an attribute', `<T><img alt="logo" /> Home</T>`],
    ['a member of a lowercase name', `<gt.T>in a <ui.Box>box</ui.Box></gt.T>`],
    [
      'a member name, a spread and a key',
      `<T><UI.Box key="k" {...rest} hidden data-id="1">in a box</UI.Box> and <a title="one\n          two">a link</a></T>`,
    ],
  ])(
    'hashes %s as the JSX transform of Babel would have it hashed',
    async (_, jsx) => {
      const code = `
      import { T, Plural } from 'gt-react';
      import * as gt from 'gt-react';
      export const App = ({ count, rest }) => ${jsx};
    `;
      const lowered = (await import('@babel/core')).transformSync(code, {
        babelrc: false,
        configFile: false,
        plugins: [
          ['@babel/plugin-transform-react-jsx', { runtime: 'automatic' }],
        ],
      })!.code!;

      const source = await runPlugin(undefined, code, { files: ['App.jsx'] });
      const compiled = await runPlugin(undefined, lowered, {
        files: ['App.jsx'],
      });

      expect(hashOf(compiled.outputs[0])).toMatch(/^[0-9a-f]{16}$/);
      expect(hashOf(source.outputs[0])).toBe(hashOf(compiled.outputs[0]));
    }
  );

  it('reports a value outside <Var> at its place in the source', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const line = 'export const App = ({ name }) => <T>Hello, {name}!</T>;';
    const code = `import { T } from 'gt-react';\n\n${line}`;

    await expect(runPlugin(undefined, code)).rejects.toThrow(
      'Encountered invalid library usage'
    );
    const reported = error.mock.calls.flat().join('\n');
    error.mockRestore();
    expect(reported).toContain(
      'Wrap the "name" variable in a <Var> component.'
    );
    expect(reported).toContain(`App.tsx:3:${line.indexOf('{name}') + 1}`);
  });

  it('reports a spread on <T> at its place in the source', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const line = 'export const App = (props) => <T {...props}>Save</T>;';
    const code = `import { T } from 'gt-react';\n\n${line}`;

    await expect(runPlugin(undefined, code)).rejects.toThrow(
      'Encountered invalid library usage'
    );
    const reported = error.mock.calls.flat().join('\n');
    error.mockRestore();
    expect(reported).toContain(
      '<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.'
    );
    expect(reported).toContain(`App.tsx:3:${line.indexOf('{...props}')}`);
  });

  it('adds the dev hot reload call of a <T> beside its JSX', async () => {
    const { outputs } = await runPlugin(
      { devHotReload: { jsx: true } },
      SOURCE
    );

    expect(outputs[0]).toContain('<T context="route" _hash="');
    expect(outputs[0]).toMatch(
      /await Promise\.all\(\[GtInternalRuntimeTranslateJsx\(/
    );
  });

  it.each([
    ['a type', `import type { JSX } from 'react/jsx-runtime';`],
    ['a type among the names', `import { type JSX } from 'react/jsx-runtime';`],
    ['only Fragment', `import { Fragment } from 'react/jsx-runtime';`],
    ['its namespace', `import * as runtime from 'react/jsx-runtime';`],
  ])(
    'reads a file that imports %s from the JSX runtime as source JSX',
    async (_, runtime) => {
      const { outputs } = await runPlugin(
        undefined,
        `${runtime}\nimport { T } from 'gt-react';\nexport const App = () => <T>Save</T>;`
      );

      expect(outputs[0]).toContain(`<T _hash="${hashOf(outputs[0])}">Save</T>`);
      expect(hashOf(outputs[0])).toMatch(/^[0-9a-f]{16}$/);
    }
  );

  it('still hashes a call the file already makes of the JSX runtime, beside its JSX', async () => {
    const code = `
      import { jsx } from 'react/jsx-runtime';
      import { T } from 'gt-react';
      export const greeting = jsx(T, { children: "Hello world" });
      export const rule = <hr />;
    `;
    const { outputs } = await runPlugin(undefined, code);

    expect(outputs[0]).toMatch(
      /jsx\(T, \{ children: "Hello world", _hash: "[0-9a-f]{16}" \}\)/
    );
    expect(outputs[0]).toContain('<hr />');
  });

  it.each([
    [
      "<T>{'Hello' as const}</T>",
      /<T _hash="[0-9a-f]{16}">\{'Hello' as const\}<\/T>/,
    ],
    [
      "<T context={'x' as const} id={('greeting' satisfies string)!}>Hello</T>",
      /_hash="[0-9a-f]{16}">Hello<\/T>/,
    ],
    [
      "<T><Plural n={count as number} one={'one' as const}>many</Plural></T>",
      /<T _hash="[0-9a-f]{16}"><Plural/,
    ],
  ])(
    'reads %s as the JavaScript that TypeScript leaves of it',
    async (jsx, expected) => {
      const { outputs } = await runPlugin(
        undefined,
        `import { T, Plural } from 'gt-react';\nexport const App = ({ count }: { count: unknown }) => ${jsx};`
      );
      expect(outputs[0]).toMatch(expected);
    }
  );

  it('hashes a quoted attribute as it is written, line break and all, as the CLI does', async () => {
    const hash = (context: string) =>
      runPlugin(
        undefined,
        `import { T } from 'gt-react';\nexport const App = () => <T context="${context}">Save</T>;`
      ).then(({ outputs }) => hashOf(outputs[0]));

    expect(await hash('first\n    second')).toBe(
      hashSource({
        source: 'Save',
        context: 'first\n    second',
        dataFormat: 'JSX',
      })
    );
    expect(await hash('first\n    second')).not.toBe(
      await hash('first second')
    );
  });

  it('reads an element given as an attribute without braces', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { outputs } = await runPlugin(
      undefined,
      `import { T } from 'gt-react';\nexport const App = () => <Button icon=<Icon /> label=<>Send</>><T>Save</T></Button>;`
    );
    const reported = error.mock.calls.flat();
    error.mockRestore();

    expect(reported).toEqual([]);
    expect(outputs[0]).toContain('<Button icon=<Icon /> label=<>Send</>>');
    expect(outputs[0]).toMatch(/<T _hash="[0-9a-f]{16}">Save<\/T>/);
  });

  it('keeps a hash the source already gives', async () => {
    const code = `
      import { T } from 'gt-react';
      export const el = <T _hash="abc">Hello world</T>;
    `;
    const { outputs } = await runPlugin(undefined, code);
    expect(outputs[0] ?? code).not.toMatch(/_hash="[0-9a-f]{16}"/);
  });

  it('hashes a <T> in an esbuild build, which hands the plugin its JSX', async () => {
    const cwd = createProject();
    fs.writeFileSync(path.join(cwd, 'App.tsx'), SOURCE);
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { outputFiles } = await build({
        absWorkingDir: cwd,
        entryPoints: ['App.tsx'],
        bundle: true,
        format: 'esm',
        jsx: 'automatic',
        write: false,
        external: ['gt-react', 'react/jsx-runtime'],
        plugins: [esbuild()],
        logLevel: 'silent',
      });
      expect(outputFiles[0].text).toMatch(
        /jsx\(T, \{ context: "route", _hash: "[0-9a-f]{16}"/
      );
    } finally {
      cwdSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('maps what follows a hashed <T> back to its line and column', async () => {
    const code = [
      "import { T } from 'gt-react';",
      'export const App = () => [<T>Hello</T>, report(1)];',
    ].join('\n');
    const file = path.join(createProject(), 'App.tsx');
    const transform = transformOf(
      gtUnplugin.raw(undefined, { framework: 'rollup' })
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result: TransformResult = await transform.call(
      { ...testContext, getNativeBuildContext: () => undefined as never },
      code,
      file
    );
    warnSpy.mockRestore();
    if (!result || typeof result === 'string') {
      throw new Error('Expected the transform to return code and a map');
    }

    expect(result.code).toContain('<T _hash="');
    expect(locate(result.code, 'report').column).toBeGreaterThan(
      locate(code, 'report').column
    );
    expect(trace(result.map, result.code, 'report')).toEqual({
      source: file,
      ...locate(code, 'report'),
    });
  });

  it('reads a .ts file as TypeScript, where <string>value is a type assertion', async () => {
    const code = `
      import { useGT } from 'gt-react';
      const t = useGT();
      export const label = <string>t\`Save\`;
    `;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { outputs } = await runPlugin(undefined, code, {
      files: ['label.ts'],
    });
    const reported = error.mock.calls.flat();
    error.mockRestore();

    expect(reported).toEqual([]);
    expect(outputs[0]).toMatch(/<string>\s*t\(\{ \$_hash: "/);
  });
});

describe('automatic JSX translation of source JSX', () => {
  const lowerWithBabel = async (code: string) =>
    (await import('@babel/core')).transformSync(code, {
      babelrc: false,
      configFile: false,
      plugins: [
        ['@babel/plugin-transform-react-jsx', { runtime: 'automatic' }],
      ],
    })!.code!;
  // What a file does, whatever order its props and imports were written in.
  const shape = (code: string) => {
    const ast = parser.parse(code, { sourceType: 'module' });
    ast.program.body = ast.program.body.filter(
      (statement) =>
        statement.type !== 'ImportDeclaration' ||
        statement.source.value !== 'react/jsx-runtime'
    );
    const sortProps = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(sortProps);
      const record = node as Record<string, unknown>;
      if (record.type === 'ObjectExpression') {
        (record.properties as { key?: { name?: string } }[]).sort((a, b) =>
          (a.key?.name ?? '').localeCompare(b.key?.name ?? '')
        );
      }
      for (const key of Object.keys(record)) {
        if (key !== 'loc') sortProps(record[key]);
      }
    };
    sortProps(ast.program);
    // The compiled form keeps jsxs() around children that became one wrapper
    return generate(ast, { compact: true, comments: false })
      .code.replace(/\b_?jsxs?\b/g, 'jsx')
      .replace(/\b_Fragment\b/g, 'Fragment');
  };
  const options = { gtConfig: parsingFlags({ enableAutoJsxInjection: true }) };

  it.each([
    '<div>Hello {name}</div>',
    '<div>\n        Hello {firstName},\n        welcome to {city}!\n      </div>',
    '<div><Select value={x}>Fallback {name}</Select></div>',
    '<div><Plural n={count} one={count}>You have {count} items</Plural></div>',
    '<div>Status: {isActive ? <span>Active</span> : <span>Inactive</span>}</div>',
    '<div>Hello <Derive>{getX()}</Derive> and {z}</div>',
    '<Card header={<h1>Title {count}</h1>}>Body</Card>',
    '<Plural n={count} one="one file">{count} files</Plural>',
    '<section><h1>Title</h1><p>{body}</p><>More <b>{bold}</b> text</></section>',
    '<div><T>Hello <Var>{name}</Var></T> and {name}</div>',
    '<div><Num>{count}</Num>{count}</div>',
    '<p children="Hello"></p>',
    '<div>{["Hello ", name]}</div>',
    '<Card children={["Hello ", name, <b>{count}</b>]} />',
    '<div>Total: {[count, " of ", total]}</div>',
    '<ul>{items.map((i) => <Plural key={i.id} n={i.count}>Many</Plural>)}</ul>',
    '<ul>{items.map((i) => <li key={i.id}>Item {i.name}</li>)}</ul>',
  ])('writes onto %s what it writes onto its compiled form', async (jsx) => {
    const code = `
        import { Select, Plural, Derive, T, Var, Num } from 'gt-react';
        export const App = () => ${jsx};
      `;
    const source = await runPlugin(options, code, { files: ['App.jsx'] });
    const compiled = await runPlugin(options, await lowerWithBabel(code), {
      files: ['App.jsx'],
    });

    expect(source.outputs[0] ?? code).not.toContain('jsx-runtime');
    expect(shape(await lowerWithBabel(source.outputs[0] ?? code))).toBe(
      shape(compiled.outputs[0] ?? (await lowerWithBabel(code)))
    );
  });

  it('wraps the children between the tags, which replace a children attribute', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = () => <p children="Unused">Hello</p>;`
    );

    expect(outputs[0]).toMatch(
      /<p children="Unused"><GtInternalTranslateJsx _hash="[0-9a-f]{16}">Hello<\/GtInternalTranslateJsx><\/p>/
    );
  });

  it('writes a children attribute back as an attribute', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = () => <p children="Hello" />;`
    );

    expect(outputs[0]).toMatch(
      /<p children=\{<GtInternalTranslateJsx _hash="[0-9a-f]{16}">\{"Hello"\}<\/GtInternalTranslateJsx>\} \/>/
    );
  });

  it('wraps inside an element given as an attribute without braces', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = ({ name }) => <Card icon=<b>Bold {name}</b> />;`
    );

    expect(outputs[0]).toMatch(
      /<Card icon=<b><GtInternalTranslateJsx _hash="[0-9a-f]{16}">Bold <GtInternalVar>\{name\}<\/GtInternalVar><\/GtInternalTranslateJsx><\/b> \/>/
    );
  });

  it('wraps a value with its type assertion', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = ({ name }: { name: unknown }) => <div>Hello {name as string}</div>;`
    );

    expect(outputs[0]).toContain(
      'Hello <GtInternalVar>{name as string}</GtInternalVar>'
    );
  });

  it('moves the key of an element it wraps whole onto the wrapper', async () => {
    const { outputs } = await runPlugin(
      options,
      `import { Plural } from 'gt-react';\nexport const App = ({ items }) => items.map((i) => <Plural key={i.id} n={i.count}>Many</Plural>);`,
      { files: ['App.jsx'] }
    );

    expect(outputs[0]).toMatch(
      /<GtInternalTranslateJsx key=\{i\.id\} _hash="[0-9a-f]{16}"><Plural n=\{i\.count\}>Many<\/Plural><\/GtInternalTranslateJsx>/
    );
  });

  it('moves every key of an element given two, so React still takes the last', async () => {
    const { outputs } = await runPlugin(
      options,
      `import { Plural } from 'gt-react';\nexport const App = ({ items }) => items.map((i) => <Plural key="default" key={i.id} n={i.count}>Many</Plural>);`,
      { files: ['App.jsx'] }
    );

    expect(outputs[0]).toMatch(
      /<GtInternalTranslateJsx key="default" key=\{i\.id\} _hash="[0-9a-f]{16}"><Plural n=\{i\.count\}>Many<\/Plural><\/GtInternalTranslateJsx>/
    );
  });

  it('leaves the key where it is beside a spread, which may carry the key React takes', async () => {
    const { outputs } = await runPlugin(
      options,
      `import { Derive } from 'gt-react';\nexport const App = ({ rows }) => rows.map((row) => <Derive key="fallback" {...row}>Hello</Derive>);`,
      { files: ['App.jsx'] }
    );

    expect(outputs[0]).toMatch(
      /<GtInternalTranslateJsx( _hash="[0-9a-f]{16}")?><Derive key="fallback" \{\.\.\.row\}>Hello<\/Derive><\/GtInternalTranslateJsx>/
    );
  });

  it('wraps without a hash when hashes are left to the browser', async () => {
    const { outputs } = await runPlugin(
      { ...options, compileTimeHash: false },
      `export const App = ({ name }) => <div>Hello {name}</div>;`
    );

    expect(outputs[0]).toContain(
      '<div><GtInternalTranslateJsx>Hello <GtInternalVar>{name}</GtInternalVar></GtInternalTranslateJsx></div>'
    );
  });

  it('hashes children written as a list in a file with no other JSX', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = ({ name }) => <p>{["Hello ", name]}</p>;`,
      { files: ['App.jsx'] }
    );

    expect(outputs[0]).toMatch(
      /<p><GtInternalTranslateJsx _hash="[0-9a-f]{16}">\{\["Hello ", <GtInternalVar>\{name\}<\/GtInternalVar>\]\}<\/GtInternalTranslateJsx><\/p>/
    );
  });

  it('wraps the text and the value in the source, and imports what it wraps them in', async () => {
    const { outputs } = await runPlugin(
      options,
      `export const App = ({ name }: { name: string }) => <div>Hello {name}</div>;`
    );

    expect(outputs[0]).toMatch(
      /^import \{ GtInternalTranslateJsx, GtInternalVar \} from ['"]gt-react['"];/
    );
    expect(outputs[0]).toMatch(
      /<div><GtInternalTranslateJsx _hash="[0-9a-f]{16}">Hello <GtInternalVar>\{name\}<\/GtInternalVar><\/GtInternalTranslateJsx><\/div>/
    );
  });
});

describe('an element whose type is not a name', () => {
  // As @tanstack/react-router ships it: the element type is chosen as the call runs.
  const CODE = `
    import { jsx, jsxs } from 'react/jsx-runtime';
    import { T } from 'gt-react';
    export function Matches({ route, router, isServer }) {
      const error = jsx((route.options.errorComponent ?? router.options.defaultErrorComponent) || ErrorComponent, { error: route.error });
      return jsxs(isServer ? SafeFragment : React.Suspense, { children: [error, jsx(T, { children: "Loading" })] });
    }
  `;

  it('is never read in a dependency, which gt generate does not read either', () => {
    const { transformInclude } = gtUnplugin.raw(undefined, {
      framework: 'vite',
    });
    const file = path.join(tempRoot, 'node_modules/router/dist/Matches.js');

    expect(transformInclude?.(file)).toBe(false);
    expect(transformInclude?.(file.replace('node_modules', 'src'))).toBe(true);
  });

  it('is read in a workspace package that the bundler leaves under node_modules, where it is a link', () => {
    const cwd = createProject();
    fs.mkdirSync(path.join(cwd, 'packages/ui'), { recursive: true });
    fs.mkdirSync(path.join(cwd, 'app/node_modules'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'packages/ui/index.jsx'), '');
    fs.symlinkSync(
      path.join(cwd, 'packages/ui'),
      path.join(cwd, 'app/node_modules/ui'),
      'dir'
    );
    const { transformInclude } = gtUnplugin.raw(undefined, {
      framework: 'vite',
    });

    expect(
      transformInclude?.(path.join(cwd, 'app/node_modules/ui/index.jsx'))
    ).toBe(true);
  });

  it('is not a use of GT, so the build goes on and the <T> beside it is hashed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { outputs } = await runPlugin(undefined, CODE, {
      files: ['Matches.js'],
    });
    const reported = error.mock.calls.flat();
    error.mockRestore();

    expect(reported).toEqual([]);
    expect(outputs[0]).toMatch(
      /jsx\(T, \{ children: "Loading", _hash: "[0-9a-f]{16}" \}\)/
    );
  });
});

describe('source map of the transform', () => {
  // A <T>, a t template and a plain call on one line: the compiler writes a
  // hash into each of the first two, which moves the third
  const CODE = [
    "import { jsx } from 'react/jsx-runtime';",
    "import { T, useGT } from 'gt-react';",
    'export function App() {',
    '  const t = useGT();',
    '  return [jsx(T, { children: "Hello" }), t`Save`, report(1)];',
    '}',
  ].join('\n');

  type Framework = 'vite' | 'rollup' | 'esbuild' | 'webpack' | 'rspack';

  /**
   * Transforms `code` as the bundler would call the plugin: `native` is what
   * unplugin's getNativeBuildContext() returns there, `viteConfig` the config
   * Vite resolved, and `environment` what Vite 6 and later give the
   * transform as `this.environment`.
   */
  async function transformFor(
    framework: Framework,
    {
      code = CODE,
      native,
      viteConfig,
      environment,
    }: {
      code?: string;
      native?: object;
      viteConfig?: object;
      environment?: object;
    } = {}
  ) {
    const cwd = createProject();
    const file = path.join(cwd, 'App.tsx');
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const plugin = gtUnplugin.raw({ precomputeMessages: false }, {
        framework,
      } as Parameters<typeof gtUnplugin.raw>[1]);
      const { configResolved } = plugin.vite ?? {};
      if (viteConfig && typeof configResolved === 'function') {
        await configResolved.call({} as never, viteConfig as never);
      }
      const result: TransformResult = await transformOf(plugin).call(
        {
          ...testContext,
          getNativeBuildContext: () => native as never,
          ...(environment && { environment }),
        },
        code,
        file
      );
      if (!result || typeof result === 'string') {
        throw new Error('Expected the transform to return code and a map');
      }
      expect(result.code).toContain('t({ $_hash: "');
      expect(result.code).toContain(', _hash: "');
      return { ...result, file };
    } finally {
      cwdSpy.mockRestore();
      warnSpy.mockRestore();
    }
  }

  it.each(['jsx(T', 't(', 'report', 'App'])(
    'maps %s back to its line and column',
    async (token) => {
      const { code, map, file } = await transformFor('rollup');
      const written = locate(code, token);
      const original = locate(CODE, token === 't(' ? 't`' : token);
      // The rewrites of this line move what follows them
      if (token === 'report') {
        expect(written.column).toBeGreaterThan(original.column);
      }
      expect(trace(map, code, token)).toEqual({ source: file, ...original });
    }
  );

  it.each<
    [
      name: string,
      framework: Framework,
      context: { native?: object; viteConfig?: object; environment?: object },
      mapped: boolean,
    ]
  >([
    [
      'a Vite build with source maps',
      'vite',
      { viteConfig: { command: 'build', build: { sourcemap: 'hidden' } } },
      true,
    ],
    [
      'a Vite dev server',
      'vite',
      { viteConfig: { command: 'serve', build: { sourcemap: false } } },
      true,
    ],
    [
      'a Vite build without source maps',
      'vite',
      { viteConfig: { command: 'build', build: { sourcemap: false } } },
      false,
    ],
    // Vite 6 and later: the environments of a build can differ
    [
      'a Vite build whose environment asks for source maps',
      'vite',
      {
        viteConfig: { command: 'build', build: { sourcemap: false } },
        environment: {
          config: { command: 'build', build: { sourcemap: true } },
        },
      },
      true,
    ],
    [
      'a Vite build whose environment asks for no source map',
      'vite',
      {
        viteConfig: { command: 'build', build: { sourcemap: true } },
        environment: {
          config: { command: 'build', build: { sourcemap: false } },
        },
      },
      false,
    ],
    // Vite writes a map for an output that asks for one
    [
      'a Vite build whose output asks for source maps',
      'vite',
      {
        viteConfig: {
          command: 'build',
          build: {
            sourcemap: false,
            rollupOptions: { output: { sourcemap: true } },
          },
        },
      },
      true,
    ],
    [
      'a Vite build with an output of several that asks for source maps',
      'vite',
      {
        viteConfig: {
          command: 'build',
          build: {
            sourcemap: false,
            rollupOptions: { output: [{}, { sourcemap: 'hidden' }] },
          },
        },
      },
      true,
    ],
    [
      'a Vite build whose outputs ask for no source map',
      'vite',
      {
        viteConfig: {
          command: 'build',
          build: {
            sourcemap: false,
            rollupOptions: { output: [{}, { sourcemap: false }] },
          },
        },
      },
      false,
    ],
    [
      'an esbuild build with source maps',
      'esbuild',
      {
        native: {
          framework: 'esbuild',
          build: { initialOptions: { sourcemap: true } },
        },
      },
      true,
    ],
    [
      'an esbuild build without source maps',
      'esbuild',
      { native: { framework: 'esbuild', build: { initialOptions: {} } } },
      false,
    ],
    // unplugin could only drop the map, or put it in place of an earlier loader's
    [
      'a webpack loader that received no map',
      'webpack',
      { native: { framework: 'webpack' } },
      false,
    ],
    [
      'an Rspack loader that received no map',
      'rspack',
      { native: { framework: 'rspack' } },
      false,
    ],
  ])('writes a map only where one is read: %s', async (...row) => {
    const [, framework, context, mapped] = row;
    const { code, map, file } = await transformFor(framework, context);
    if (!mapped) {
      expect(map).toBeNull();
      return;
    }
    expect(trace(map, code, 'report')).toEqual({
      source: file,
      ...locate(CODE, 'report'),
    });
  });

  it.each(['webpack', 'rspack'] as const)(
    'traces its map through the map a %s loader received',
    async (framework) => {
      // What an earlier loader made of a source with other lines and columns
      const source = CODE.replace('export', '\n\nexport').replace(
        'report',
        '    report'
      );
      const earlier = generate(
        parser.parse(source, { sourceType: 'module' }),
        { sourceMaps: true, sourceFileName: '/app/src/App.tsx' },
        source
      );
      expect(locate(earlier.code, 'report')).not.toEqual(
        locate(source, 'report')
      );
      const { code, map } = await transformFor(framework, {
        code: earlier.code,
        native: { framework, inputSourceMap: earlier.map },
      });
      expect(trace(map, code, 'report')).toEqual({
        source: '/app/src/App.tsx',
        ...locate(source, 'report'),
      });
      expect((map as { sourcesContent: string[] }).sourcesContent).toEqual([
        source,
      ]);
    }
  );

  // esbuild reads the map a file names, and once the transform returns one,
  // only that: unplugin appends it to the file as another comment
  it.each<
    [
      name: string,
      input: { sources: string[]; sourceRoot?: string; inline?: boolean },
      source: string,
    ]
  >([
    // An inline map is in the file, so its sources are relative to the file
    ['inline', { sources: ['../src/App.tsx'], inline: true }, '../src/App.tsx'],
    ['in a file', { sources: ['../../src/App.tsx'] }, '../src/App.tsx'],
    [
      'in a file, under a root that is a path',
      { sources: ['App.tsx'], sourceRoot: '../../src' },
      '../src/App.tsx',
    ],
    [
      'in a file, under a root that is a URL',
      { sources: ['App.tsx'], sourceRoot: 'https://example.com/src/' },
      'https://example.com/src/App.tsx',
    ],
    [
      'inline, under a root that is a URL',
      {
        sources: ['App.tsx'],
        sourceRoot: 'https://example.com/src/',
        inline: true,
      },
      'https://example.com/src/App.tsx',
    ],
    [
      'in a file, under a root with a scheme of a bundler',
      { sources: ['App.tsx'], sourceRoot: 'webpack:///src/' },
      'webpack:///src/App.tsx',
    ],
    [
      'inline, under a root with a scheme of a bundler',
      { sources: ['App.tsx'], sourceRoot: 'webpack:///src/', inline: true },
      'webpack:///src/App.tsx',
    ],
    [
      'inline, with a source that is a URL',
      { sources: ['webpack://app/src/App.tsx'], inline: true },
      'webpack://app/src/App.tsx',
    ],
  ])(
    'traces its map through the map an esbuild input names %s',
    async (_name, { inline, ...input }, expected) => {
      const cwd = createProject();
      const source = CODE.replace('export', '\n\nexport').replace(
        'report',
        '    report'
      );
      const earlier = generate(
        parser.parse(source, { sourceType: 'module' }),
        { sourceMaps: true, sourceFileName: 'App.tsx' },
        source
      );
      fs.mkdirSync(path.join(cwd, 'lib/maps'), { recursive: true });
      const map = JSON.stringify({ ...earlier.map, ...input });
      fs.writeFileSync(path.join(cwd, 'lib/maps/compiled.js.map'), map);
      const url = inline
        ? `data:application/json;base64,${btoa(map)}`
        : 'maps/compiled.js.map';
      fs.writeFileSync(
        path.join(cwd, 'lib/compiled.js'),
        `${earlier.code}\n//# sourceMappingURL=${url}\n`
      );
      const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const { outputFiles } = await build({
          absWorkingDir: cwd,
          entryPoints: ['lib/compiled.js'],
          outdir: 'dist',
          bundle: true,
          format: 'esm',
          sourcemap: 'external',
          write: false,
          external: ['gt-react', 'react/jsx-runtime'],
          plugins: [esbuild({ precomputeMessages: false })],
          logLevel: 'silent',
        });
        const [bundled, code] = outputFiles.map((file) => file.text);
        expect(code).toContain('t({ $_hash: "');
        expect(trace(bundled, code, 'report')).toEqual({
          source: expected,
          ...locate(source, 'report'),
        });
        expect(JSON.parse(bundled).sourcesContent).toEqual([source]);
      } finally {
        cwdSpy.mockRestore();
        warnSpy.mockRestore();
      }
    }
  );
});

describe('a file that names no GT package', () => {
  // A parse fails on this, so an error says the file was read
  const BROKEN = 'export const App = () => <p>Hello</p;';

  it('visits declarations only during scope collection when require is just text', async () => {
    const visit = vi.spyOn(NodePath.prototype, 'visit');
    onTestFinished(() => visit.mockRestore());

    const { outputs } = await runPlugin(
      undefined,
      String.raw`export const key = "required\u0000value";`
    );

    expect(outputs[0]).toBeNull();
    expect(
      visit.mock.contexts.filter(
        (context) =>
          context instanceof NodePath && context.isVariableDeclarator()
      )
    ).toHaveLength(1);
  });

  it('is not read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());

    const { outputs } = await runPlugin(undefined, BROKEN);

    expect(outputs[0]).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['names one', undefined, `import 'gt-react';\n${BROKEN}`],
    [
      'names one with an escape',
      undefined,
      `import { T } from 'gt\\x2dreact';\n${BROKEN}`,
    ],
    [
      'names one with an escape after comments',
      undefined,
      `import { T } from /* generated */ // by a tool\n 'gt\\x2dreact';\n${BROKEN}`,
    ],
    ...['\r', '\u2028', '\u2029'].map((end) => [
      `names one with an escape after a comment ended by ${JSON.stringify(end)}`,
      undefined,
      `import { T } from // by a tool${end} 'gt\\x2dreact';\n${BROKEN}`,
    ]),
    [
      'gets its JSX translated automatically',
      { enableAutoJsxInjection: true },
      BROKEN,
    ],
  ])('is read when it %s', async (_, options, code) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());

    await runPlugin(options, code);

    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('Error processing')
    );
  });
});

describe('running before the other transforms', () => {
  it.each(['vite', 'rollup', 'esbuild'] as const)(
    'asks %s to run its transform first',
    (framework) => {
      const plugin = gtUnplugin.raw(PROJECT_SETTINGS, { framework });
      expect(plugin.transform).toMatchObject({ order: 'pre' });
      expect(plugin.enforce).toBeUndefined();
    }
  );

  it.each(['webpack', 'rspack'] as const)(
    'asks %s to run its loader before the others',
    (framework) => {
      const plugin = gtUnplugin.raw(PROJECT_SETTINGS, {
        framework,
      } as Parameters<typeof gtUnplugin.raw>[1]);
      expect(plugin.enforce).toBe('pre');
    }
  );

  it('reads the syntax a TypeScript file holds before it is compiled', async () => {
    const code = `
      import config from './config.json' with { type: 'json' };
      import { T } from 'gt-react';
      class Store { accessor open = false; }
      export async function App() {
        await using lock = acquire(config);
        return <T>Hello world</T> satisfies unknown;
      }
    `;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { outputs } = await runPlugin(undefined, code);
    const reported = error.mock.calls.flat();
    error.mockRestore();

    expect(reported).toEqual([]);
    expect(outputs[0]).toContain('<T _hash="');
    expect(outputs[0]).toContain('await using lock = acquire(config);');
  });

  it.each([
    'const t = useGT() as GT;',
    'const t = useGT()!;',
    'const t = <GT>(await getGT());',
  ])('hashes a template whose tag comes from %s', async (declaration) => {
    const { outputs } = await runPlugin(
      undefined,
      `import { useGT, getGT, type GT } from 'gt-react';\n${declaration}\nexport const label = t\`Save\`;`,
      { files: ['label.ts'] }
    );
    expect(outputs[0]).toContain('t({ $_hash: "');
  });

  // What React Compiler makes of <T><p>From <Var>{from}</Var> to <Var>{to}</Var>.</p></T>
  const COMPILED_BY_REACT = `
    import { c as _c } from 'react/compiler-runtime';
    import { T, Var, useGT } from 'gt-react';
    export function Journey({ from, to }) {
      const $ = _c(4);
      const t = useGT();
      let t0;
      if ($[0] !== from) { t0 = <Var>{from}</Var>; $[0] = from; $[1] = t0; } else { t0 = $[1]; }
      let t1;
      if ($[2] !== to) { t1 = <Var>{to}</Var>; $[2] = to; $[3] = t1; } else { t1 = $[3]; }
      return <T><p title={t\`Route\`}>From {t0} to {t1}.</p></T>;
    }
  `;

  it.each([
    ['a type', `import type { c } from 'react-compiler-runtime';`],
    [
      'another helper',
      `import { clearRenderCounterRegistry } from 'react-compiler-runtime';`,
    ],
    ['its namespace', `import * as runtime from 'react-compiler-runtime';`],
  ])(
    'reads a file that imports %s from the runtime of React Compiler, which it has not compiled',
    async (_, runtime) => {
      const { outputs, warnings } = await runPlugin(
        undefined,
        `${runtime}\nimport { T } from 'gt-react';\nexport const App = () => <T>Save</T>;`
      );

      expect(outputs[0]).toContain('<T _hash="');
      expect(
        warnings.filter((warning) => String(warning).includes('React Compiler'))
      ).toEqual([]);
    }
  );

  it.each([
    ['react/compiler-runtime', 'React 19'],
    ['react-compiler-runtime', 'React 17 and 18'],
  ])(
    'leaves the <T> of a file React Compiler compiled first (%s, for %s) to the browser, and says so once',
    async (runtime) => {
      const { outputs, warnings } = await runPlugin(
        { gtConfig: parsingFlags({ enableAutoJsxInjection: true }) },
        COMPILED_BY_REACT.replace('react/compiler-runtime', runtime),
        {
          files: ['Journey.tsx', 'Other.tsx'],
        }
      );

      for (const output of outputs) {
        expect(output).toContain('t({ $_hash: "');
        expect(output).not.toContain('_hash=');
      }
      const said = warnings.filter((warning) =>
        String(warning).includes('React Compiler')
      );
      expect(said).toHaveLength(1);
      expect(said[0]).toContain(
        'List the General Translation plugin before the plugin that runs React Compiler'
      );
      expect(said[0]).toContain('Journey.tsx');
      // With automatic JSX translation on, its text is not wrapped, which the warning has to say
      expect(said[0]).toContain(
        'text that enableAutoJsxInjection would wrap is left untranslated'
      );
    }
  );
});

describe('bundler adapters', () => {
  it('exposes a factory for every supported bundler, including rspack', () => {
    for (const adapter of [webpack, vite, rollup, rspack, esbuild]) {
      expect(typeof adapter).toBe('function');
    }
  });
});

describe('package entries', () => {
  it('loads the internal entry without Babel, the main entry from ESM, and package.json', () => {
    const script = `
      import { createRequire } from 'node:module';
      import * as internal from '@generaltranslation/compiler/internal';
      const require = createRequire(import.meta.url);
      const loaded = () => Object.keys(require.cache);
      const internalLoadsBabel = loaded().some((file) => file.includes('@babel'));
      const { vite, webpack, rollup, rspack, esbuild } = await import('@generaltranslation/compiler');
      console.log(JSON.stringify({
        internal: Object.keys(internal).filter((name) => typeof internal[name] === 'function').sort(),
        internalLoadsBabel,
        mainLoadsBabel: loaded().some((file) => file.includes('@babel')),
        adapters: [vite, webpack, rollup, rspack, esbuild].map((adapter) => typeof adapter),
        packageJson: require(require.resolve('@generaltranslation/compiler/package.json')).name,
      }));
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8' }
    );
    expect(JSON.parse(output)).toEqual({
      internal: [
        'findHashTokens',
        'findJsxHashes',
        'findMessageReaders',
        'findPinnedHashes',
        'findTemplateHashes',
        'moveSourceMapFile',
        'trackReplacements',
      ],
      internalLoadsBabel: false,
      mainLoadsBabel: true,
      adapters: Array(5).fill('function'),
      packageJson: '@generaltranslation/compiler',
    });
  });
});
describe('compiler-cli-parity source fixtures', () => {
  it.each(compilerCliParity)('$name', async (fixture) => {
    const output = await transformWithPlugin(
      {
        compileTimeHash: true,
        enableAutoJsxInjection: fixture.auto,
        precomputeMessages: false,
      },
      fixture.jsx
    );
    const hashes = [...(output ?? '').matchAll(/\b_hash="([a-f0-9]+)"/g)].map(
      (match) => match[1]
    );
    expect(hashes).toEqual(
      fixture.sources.map((entry) =>
        hashSource({ ...entry, dataFormat: 'JSX' })
      )
    );
  });
});

it.each([
  "const runtime = require('other');",
  "const require = local; const runtime = require('react/jsx-runtime');",
  "let runtime = require('react/jsx-runtime'); runtime = local;",
])('ignores a non-React JSX runtime: %s', async (setup) => {
  const source = `import {T} from 'gt-react'; ${setup} (0,runtime.jsx)(T,{...props,children:'Book'});`;
  expect(
    await transformWithPlugin({ compileTimeHash: true }, source)
  ).toBeNull();
});

it.each([
  'import {T} from "gt-react"; const page=<T {...props}>Book</T>;',
  'const T=require("gt-react").T; const page=<T {...props}>Book</T>;',
  'const {T}=require("gt-react"); const runtime=require("react/jsx-runtime"); (0,runtime.jsx)(T,{...props,children:"Book"});',
])('validates a translation root without insertion: %s', async (source) => {
  await expect(
    transformWithPlugin(
      {
        compileTimeHash: true,
        enableAutoJsxInjection: false,
        disableBuildChecks: false,
        precomputeMessages: false,
      },
      source
    )
  ).rejects.toThrow('Encountered invalid library usage');
});
