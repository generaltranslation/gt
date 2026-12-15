import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createSdkExtractor } from '../extract.ts';
import { parseSdkPage, shouldCheckExample } from '../pages.ts';
import { renderSdkPage } from '../reference.ts';

export const DEFAULT_TIMEOUT_MS = 1250;
export const DEFAULT_COMPRESSION = false;
export declare class Runtime {
  /** @param config - Client settings. */
  constructor(config: Config);
  /**
   * @param sources - Entries to translate.
   * @param timeout - Time per attempt in milliseconds.
   */
  batch(
    sources: string[],
    /** @defaultValue DEFAULT_TIMEOUT_MS */
    timeout?: number
  ): string[];
  batch(sources: Map<string, string>, timeout?: number): Map<string, string>;
  private hidden(): void;
}
export type Config = {
  /** API origin. */
  baseUrl: string;
  /** Retry budget.
   * @defaultValue 3
   */
  retries?: number;
  userTokenProvider?: string;
  $_hash?: string;
  /** @internal */
  debug?: string;
};
export declare function make(config: Config): Runtime;
/** @param options - Client settings. */
export declare function setup(options: Config): Runtime;
export declare function undocumented(text: string): void;
/** @param value - The selected value. */
export declare function identity<T extends number | string>(value: T): T;
export declare function snapshot(): {
  readonly current: string;
};
export declare function Card(props: Config): string;
type ItemProps<Item> = {
  /** Selected item. */
  value: Item;
};
export declare function Single<T extends string>(props: ItemProps<T>): T;
export declare function Label({ baseUrl }: Config): string;
type GTComponent<Props> = { new (): Props };
export declare const Notice: GTComponent<Config>;
export type Unsafe = {
  /** Private choice. */
  options: Options;
};
export declare function defaultOnly(): string;
export type { defaultOnly as justAType };
type Callback = (value: string) => number;
type LocalOptions = { message: string };
export type { LocalOptions as OptionsForCall };
export declare function readOptions(): LocalOptions;
export type { Callback };
export type Missing = { text: string };
export type Settings = {
  /** Compress requests.
   * @defaultValue DEFAULT_COMPRESSION
   */
  compression?: boolean;
  /** Cookie name.
   * @defaultValue defaultLocaleCookieName
   */
  cookie?: string;
};
export type Commented = {
  /** Use <Tag /> or {value}. */
  literal: string;
  /** See [Intl](https://example.org/Global_Objects/Intl#Locale_negotiation) and `locale`. */
  reference: string;
};
type Locale = string;
export type Choice = {
  /** Select a mode. */
  mode?: NonNullable<{ mode?: 'standard' | 'fast' }['mode']>;
};
type Listener = (locale: string) => void;
type Snapshot = Record<Locale, Config>;
/** @param listener - Called when the locale changes. */
export declare function listen(listener: Listener): Snapshot;
export declare function fromImport(): import('./reference.test.ts').Config;
export type Nullable = {
  /** Locale or null to reset. */
  locale?: Locale | null;
};

export declare class OrgHandle {
  createApiKey(body: string): string;
}
export declare class ProjectHandle {
  createApiKey(body: string): string;
}
export type CreateOrgApiKeyResponse = { id: string };
export type CreateCliWizardSessionResponse = { id: string };
export declare function wizard(): CreateCliWizardSessionResponse;
export type Narrowed = { policy?: 'a' | 'b' } & { policy?: 'a' };
export type Mapped = { [K in keyof Config]: number };
type Options = { locale: string };
export declare function format(options: Options): string;

const cookieNames = resolve(
  import.meta.dirname,
  '../../../../packages/i18n/src/utils/cookieNames.ts'
);
const extract = createSdkExtractor(
  new Map([
    ['sdk/runtime', import.meta.filename],
    ['sdk/api', import.meta.filename],
  ]),
  [cookieNames]
);
const header = '---\ntitle: Reference\n---\n\n';
const parameters = '{/* sdk:call sdk/runtime#Runtime.batch */}';
const page = `${header}${parameters}
{/* /sdk */}

### Time limit [#timeout]

Authored prose.

{/* sdk:properties sdk/api#Config */}
{/* /sdk */}

{/* sdk:returns sdk/api#make */}
{/* /sdk */}
`;
function generate(input: string) {
  const parsed = parseSdkPage(input, 'batch.mdx');
  if (!parsed) throw new Error('Expected SDK markers');
  return renderSdkPage(parsed, extract);
}

it('writes compact Markdown with overloads, defaults and links only to existing details', () => {
  const output = generate(page);
  expect(output).toContain('| Parameter | Type | Description |');
  expect(output).toContain(
    '| `sources` | `string[] \\| Map<string, string>` | Entries to translate. |'
  );
  expect(output).toContain(
    '| [`timeout?`](#timeout) | `number` | Time per attempt in milliseconds. Default: `1250` |'
  );
  expect(output).toContain('**Returns:** `string[]` or `Map<string, string>`');
  expect(output).toContain('| `baseUrl` | `string` | API origin. |');
  expect(output).toContain(
    '| `retries?` | `number` | Retry budget. Default: `3` |'
  );
  expect(output).not.toMatch(/userTokenProvider|debug|\$_hash/);
  expect(output).toContain('**Returns:** `Runtime`');
  expect(output).toContain('### Time limit [#timeout]\n\nAuthored prose.');
  expect(generate(output)).toBe(output);
  expect(generate(output.replace('Retry budget.', 'Manual override.'))).toBe(
    output
  );
});

it('quotes MDX in comments and preserves Markdown code and URL destinations', () => {
  const output = generate(
    header + '{/* sdk:properties sdk/api#Commented */}\n{/* /sdk */}'
  );
  expect(output).toContain('Use \\<Tag /> or \\{value}.');
  expect(output).toContain(
    '[Intl](https://example.org/Global_Objects/Intl#Locale_negotiation) and `locale`.'
  );
});

it('links a field to the explicit heading ID instead of its implicit slug', () => {
  const output = generate(page + '\n### `baseUrl` [#base-url]\n');
  expect(output).toContain('[`baseUrl`](#base-url)');
  expect(output).not.toContain('](#baseurl)');
});

it('links parameters to their exact type before an unrelated field heading', () => {
  const output = generate(`${header}## Options [#options]

{/* sdk:parameters sdk/api#setup */}
{/* /sdk */}

#### Config [#client-settings]
`);
  expect(output).toContain('[`options`](#client-settings)');
});

it('refuses to overwrite a second, handwritten table inside a region', () => {
  const handwritten =
    '| Option | Note |\n| --- | --- |\n| other | Handwritten |';
  const output = generate(page.replace('sdk:call', 'sdk:parameters'));
  expect(() =>
    generate(output.replace('{/* /sdk */}', handwritten + '\n\n{/* /sdk */}'))
  ).toThrow(/authored/i);
});

it('rejects internal authentication in example-only guides', () => {
  const guide = '---\ntitle: Guide\nsdk: { checkExamples: true }\n---\n';
  expect(() =>
    parseSdkPage(
      guide +
        "```ts\nimport type { UserTokenProvider } from 'generaltranslation';\n```\n",
      'guide.mdx'
    )
  ).toThrow(/guide.mdx:.*internal authentication/);
});

it('keeps fenced examples and source line endings intact', () => {
  const example = '```mdx\n' + parameters + '\n```\n';
  const input = (page + example).replaceAll('\n', '\r\n');
  const output = generate(input);
  expect(output.endsWith(example.replaceAll('\n', '\r\n'))).toBe(true);
  expect(output).not.toMatch(/(?<!\r)\n/);
});

it('reads constructor arguments without treating the instance as a callable', () => {
  const constructor = extract('sdk/api', 'Runtime');
  expect(
    constructor.kind === 'function' && constructor.parameters().get('config')
  ).toEqual({
    type: 'Config',
    optional: false,
    description: 'Client settings.',
  });
});

it('uses the component constraint for a forwarded generic prop', () => {
  expect(extract('sdk/api', 'Single').properties().get('value')?.type).toBe(
    'T extends string'
  );
});

it('uses the published name of an aliased return type', () => {
  const facts = extract('sdk/api', 'readOptions');
  expect(facts.kind === 'function' && facts.returns()).toEqual([
    'OptionsForCall',
  ]);
});

it('keeps declared generics and anonymous return objects readable', () => {
  const generated = generate(
    header +
      '{/* sdk:returns sdk/api#identity */}\n{/* /sdk */}\n\n{/* sdk:returns sdk/api#snapshot */}\n{/* /sdk */}'
  );
  expect(generated).toContain('**Returns:** `T`');
  const identity = extract('sdk/api', 'identity');
  expect(
    identity.kind === 'function' && identity.parameters().get('value')?.type
  ).toBe('T extends number | string');
  expect(generated).toContain('**Returns:** `{ readonly current: string; }`');
});

it.each(['Card', 'Label', 'Notice'])(
  'reads declared props of %s without exposing private fields',
  (name) => {
    const output = generate(
      header + `{/* sdk:properties sdk/api#${name} */}\n{/* /sdk */}`
    );
    expect(output).toContain('`baseUrl`');
    expect(output).toContain('`retries?`');
    expect(output).not.toMatch(/userTokenProvider|debug|\$_hash/);
  }
);

it('renders simple aliases and public import types without leaking declaration names', () => {
  const listener = extract('sdk/api', 'listen');
  if (listener.kind !== 'function') throw new Error('Expected a function');
  expect(listener.parameters().get('listener')?.type).toBe(
    '(locale: string) => void'
  );
  expect(listener.returns()).toEqual(['Record<string, Config>']);
  const imported = extract('sdk/api', 'fromImport');
  expect(imported.kind === 'function' && imported.returns()).toEqual([
    'Config',
  ]);
});

it('publishes indexed literal choices in stable order', () => {
  expect(extract('sdk/api', 'Choice').properties().get('mode')?.type).toBe(
    "'fast' | 'standard'"
  );
});

it('retains null on optional properties and expands private primitive names', () => {
  expect(extract('sdk/api', 'Nullable').properties().get('locale')).toEqual({
    type: 'string | null',
    optional: true,
    description: 'Locale or null to reset.',
  });
});

it('allows a declared callback type without treating a type-only value as callable', () => {
  expect(
    generate(header + '{/* sdk:returns sdk/api#Callback */}\n{/* /sdk */}')
  ).toContain('**Returns:** `number`');
  expect(() =>
    generate(header + '{/* sdk:returns sdk/api#justAType */}\n{/* /sdk */}')
  ).toThrow(/type-only/);
});

it('resolves boolean defaults, including false', () => {
  expect(
    extract('sdk/api', 'Settings').properties().get('compression')?.default
  ).toBe('false');
});

it('can resolve defaults from a private entry without publishing that entry', () => {
  expect(
    extract('sdk/api', 'Settings').properties().get('cookie')?.default
  ).toMatch(/^".+"$/);
  expect(() => extract(cookieNames, 'defaultLocaleCookieName')).toThrow(
    /public entry/
  );
});

it.each([
  ['Runtime.batch', 'Runtime.hidden', /batch.mdx:5:.*Runtime.hidden/],
  ['sdk/runtime', 'bad-entry', /batch.mdx:5:.*public entry/],
  ['Runtime.batch', 'undocumented', /batch.mdx:5:.*text.*TSDoc/],
  ['#Config', '#Missing', /text.*TSDoc/],
  ['#Config', '#Unsafe', /Options/],
  ['#Config', '#make', /object type/],
  ['#make', '#Config', /return type/],
  ['sdk:returns', 'sdk:return', /marker/],
  ['sdk/api#Config', 'sdk/api', /marker/],
  [parameters, '', /unexpected.*end/i],
  ['{/* /sdk */}', parameters, /nested/i],
  ['{/* /sdk */}', 'Do not delete.\n{/* /sdk */}', /authored/i],
  [
    '{/* sdk:returns sdk/api#make */}\n{/* /sdk */}',
    parameters,
    /missing.*end/i,
  ],
] as const)('rejects %s changed to %s', (from, to, reason) => {
  expect(() => generate(page.replace(from, to))).toThrow(reason);
});

it('excludes user-only key operations and their types without hiding project key creation', () => {
  expect(() => extract('sdk/api', 'OrgHandle.createApiKey')).toThrow(/public/);
  expect(() => extract('sdk/api', 'CreateOrgApiKeyResponse')).toThrow(/public/);
  expect(extract('sdk/api', 'ProjectHandle.createApiKey').kind).toBe(
    'function'
  );
});

it('blocks internal HTTP operations even through a public helper return type', () => {
  expect(() =>
    generate(header + '{/* sdk:returns sdk/api#wizard */}\n{/* /sdk */}')
  ).toThrow(/internal/);
});

it.each(['Narrowed', 'Mapped'])(
  'rejects misleading declared types for %s',
  (symbol) => {
    const facts = extract('sdk/api', symbol);
    if (facts.kind !== 'object') throw new Error('Expected an object');
    expect(() => facts.properties()).toThrow(/property/i);
  }
);

it('does not publish private parameter type names', () => {
  const facts = extract('sdk/api', 'format');
  if (facts.kind !== 'function') throw new Error('Expected a function');
  expect(() => facts.parameters()).toThrow(/Options/);
});

it('ignores prose and fenced MDX, and only accepts guide opt-in metadata', () => {
  expect(
    parseSdkPage(header + '```mdx\n' + parameters + '```\n')
  ).toBeUndefined();
  expect(parseSdkPage(header + 'Ordinary prose.')).toBeUndefined();
  expect(() =>
    parseSdkPage(
      header.replace('title:', 'sdk: { from: sdk/api, symbol: make }\ntitle:')
    )
  ).toThrow(/sdk/);
  const guide = '---\ntitle: Guide\nsdk:\n  checkExamples: true\n---\n';
  expect(parseSdkPage(guide)?.blocks).toEqual([]);
  expect(() =>
    parseSdkPage(guide.replace('true', '"true"'), 'guide.mdx')
  ).toThrow(/guide.mdx:4:.*sdk.checkExamples/);
  expect(
    shouldCheckExample({
      type: 'code',
      lang: 'ts',
      value: '',
      meta: 'title="no-check"',
    })
  ).toBe(true);
  expect(
    shouldCheckExample({
      type: 'code',
      lang: 'typescript',
      value: '',
      meta: 'title="src/demo.ts" no-check',
    })
  ).toBe(false);
});
