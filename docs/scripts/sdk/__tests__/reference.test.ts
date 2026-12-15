import { expect, it } from 'vitest';
import { createSdkExtractor } from '../extract.ts';
import { parseSdkPage, shouldCheckExample } from '../pages.ts';
import { collectSdkFacts } from '../reference.ts';

export const DEFAULT_TIMEOUT_MS = 1250;
export declare class Runtime {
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
  /** @internal */
  debug?: string;
};
export declare function make(config: Config): Runtime;
export declare function undocumented(text: string): void;
/** @param value - The selected value. */
export declare function identity<T>(value: T): T;
export declare function snapshot(): {
  readonly current: string;
};
export declare function Card(props: Config): string;
export declare function Label({ baseUrl }: Config): string;
type GTComponent<Props> = { new (): Props };
export declare const Notice: GTComponent<Config>;
export type Unsafe = {
  /** Private choice. */
  options: Options;
};
export declare function defaultOnly(): string;
export type { defaultOnly as justAType };
export type Missing = { text: string };
type Locale = string;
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

it('keeps declared generics and anonymous return objects readable', () => {
  const generated = generate(
    header +
      '<SDKReturns from="sdk/api" symbol="identity" />\n\n<SDKReturns from="sdk/api" symbol="snapshot" />'
  );
  expect(generated.symbols['sdk/api#identity']?.returns).toEqual(['T']);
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

it('retains null on optional properties and expands private primitive names', () => {
  expect(extract('sdk/api', 'Nullable').properties().get('locale')).toEqual({
    type: 'string | null',
    optional: true,
    description: 'Locale or null to reset.',
  });
});

it('never publishes functions that are only exported as types', () => {
  expect(() =>
    generate(header + '<SDKReturns from="sdk/api" symbol="justAType" />')
  ).toThrow(/type-only/);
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
