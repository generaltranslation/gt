import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createSdkExtractor } from '../extract.ts';
import { parseSdkPage, shouldCheckExample } from '../pages.ts';
import { collectSdkFacts } from '../reference.ts';

export const DEFAULT_TIMEOUT_MS = 1250;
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
  /** Cookie name.
   * @defaultValue defaultLocaleCookieName
   */
  cookie?: string;
};
type Locale = string;
export type Choice = {
  /** Select a mode. */
  mode?: NonNullable<{ mode?: 'fast' | 'standard' }['mode']>;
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

const extract = createSdkExtractor(
  new Map([
    ['sdk/runtime', import.meta.filename],
    ['sdk/api', import.meta.filename],
  ])
);
const header = '---\ntitle: Reference\n---\n\n';
const parameters =
  '<SDKParameters from="sdk/runtime" symbol="Runtime.batch" />';
const page = `${header}${parameters}

<SDKReturns symbol="Runtime.batch" from="sdk/runtime" />

<SDKProperties from="sdk/api" symbol="Config" />

<SDKReturns from="sdk/api" symbol="make" /> returned by the client factory.
`;
function generate(input: string) {
  const parsed = parseSdkPage(input, 'batch.mdx');
  if (!parsed) throw new Error('Expected SDK blocks');
  return collectSdkFacts([parsed], extract);
}

it('uses only SDK comments, resolved defaults and overloads, excluding non-public fields', () => {
  expect(generate(page).symbols).toEqual({
    'sdk/api#Config': {
      properties: {
        baseUrl: {
          type: 'string',
          optional: false,
          description: 'API origin.',
        },
        retries: {
          type: 'number',
          optional: true,
          description: 'Retry budget.',
          default: '3',
        },
      },
    },
    'sdk/api#make': { returns: ['Runtime'] },
    'sdk/runtime#Runtime.batch': {
      parameters: {
        sources: {
          type: 'string[] | Map<string, string>',
          optional: false,
          description: 'Entries to translate.',
        },
        timeout: {
          type: 'number',
          optional: true,
          description: 'Time per attempt in milliseconds.',
          default: '1250',
        },
      },
      returns: ['string[]', 'Map<string, string>'],
    },
  });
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
      '<SDKReturns from="sdk/api" symbol="identity" />\n\n<SDKReturns from="sdk/api" symbol="snapshot" />'
  );
  expect(generated.symbols['sdk/api#identity']?.returns).toEqual(['T']);
  const identity = extract('sdk/api', 'identity');
  expect(
    identity.kind === 'function' && identity.parameters().get('value')?.type
  ).toBe('T extends number | string');
  expect(generated.symbols['sdk/api#snapshot']?.returns).toEqual([
    '{ readonly current: string; }',
  ]);
});

it.each(['Card', 'Label', 'Notice'])(
  'reads declared props of %s without exposing private fields',
  (name) => {
    const generated = generate(
      header + `<SDKProperties from="sdk/api" symbol="${name}" />`
    );
    expect(
      Object.keys(generated.symbols[`sdk/api#${name}`]?.properties ?? {})
    ).toEqual(['baseUrl', 'retries']);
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

it('publishes literal choices rather than their indexed access expression', () => {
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
    generate(header + '<SDKReturns from="sdk/api" symbol="Callback" />')
      .symbols['sdk/api#Callback']?.returns
  ).toEqual(['number']);
  expect(() =>
    generate(header + '<SDKReturns from="sdk/api" symbol="justAType" />')
  ).toThrow(/type-only/);
});

it('can resolve defaults from a private entry without publishing that entry', () => {
  const privateDefaults = createSdkExtractor(
    new Map([['sdk', import.meta.filename]]),
    [
      resolve(
        import.meta.dirname,
        '../../../../packages/i18n/src/utils/cookieNames.ts'
      ),
    ]
  );
  expect(
    privateDefaults('sdk', 'Settings').properties().get('cookie')?.default
  ).toMatch(/^".+"$/);
  expect(() => privateDefaults('sdk/private', 'Config')).toThrow(
    /public entry/
  );
});

it('ignores authored prose and repeated references', () => {
  expect(
    generate(
      page + '\nMore prose.\n\n<SDKReturns from="sdk/api" symbol="make" />\n'
    )
  ).toEqual(generate(page));
});

it.each([
  ['Runtime.batch', 'Runtime.hidden', /batch.mdx:5:.*Runtime.hidden/],
  ['sdk/runtime', 'bad-entry', /batch.mdx:5:.*public entry/],
  ['symbol="Runtime.batch"', 'symbol={value}', /literal/],
  [
    'symbol="Runtime.batch"',
    'symbol="undocumented"',
    /batch.mdx:5:.*text.*TSDoc/,
  ],
  ['symbol="Config"', 'symbol="Missing"', /text.*TSDoc/],
  ['symbol="Config"', 'symbol="Unsafe"', /Options/],
  ['symbol="Config"', 'symbol="make"', /object type/],
  ['symbol="make"', 'symbol="Config"', /return type/],
  ['SDKReturns', 'SDKReturn', /SDKReturn/],
  [
    '/>',
    '><Param name="sources">Custom text</Param></SDKParameters>',
    /empty|self-closing/,
  ],
  [
    '/>',
    '><SDKReturns from="sdk/api" symbol="make" /></SDKParameters>',
    /empty|self-closing/,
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
    generate(header + '<SDKReturns from="sdk/api" symbol="wizard" />')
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
