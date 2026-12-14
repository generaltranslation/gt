import { expect, it } from 'vitest';
import { createSdkExtractor } from '../sdk-facts.ts';
import { parseSdkPage, shouldCheckExample } from '../sdk-pages.ts';
import { collectSdkFacts } from '../sdk-reference.ts';

export declare class Runtime {
  batch(sources: string[], timeout?: number): string[];
  batch(sources: Map<string, string>, timeout?: number): Map<string, string>;
  private hidden(): void;
}
export type Config = {
  baseUrl: string;
  userTokenProvider?: string;
  /** @internal */
  debug?: string;
};
export declare function make(config: Config): Runtime;

/**
 * @param text - Text to hash.
 * @param signal - Cancellation signal.
 */
export declare function hash(text: string, signal?: AbortSignal): string;
export type Documented = {
  /** Retry budget.
   * @defaultValue 3
   */
  retries?: number;
  /** @internal */
  secret?: string;
  userTokenProvider?: string;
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
const parameters = `<SDKParameters from="sdk/runtime" symbol="Runtime.batch">
  <Param name="sources">Entries with \`metadata\`.</Param>
  <Param name="timeout" href="#wait" default="100">Per request.</Param>
</SDKParameters>

### Time limit [#wait]

Authored paragraph.
`;
const page = `${header}${parameters}
<SDKReturns symbol="Runtime.batch" from="sdk/runtime" />

<SDKProperties from="sdk/api" symbol="Config">
  <Param name="baseUrl">Service URL.</Param>
</SDKProperties>

<SDKReturns from="sdk/api" symbol="make" /> returned by the client factory.
`;
function generate(input: string) {
  const parsed = parseSdkPage(input, 'batch.mdx');
  if (!parsed) throw new Error('Expected SDK blocks');
  return collectSdkFacts([parsed], extract);
}

it('publishes only requested facts and preserves overloads, independent of descriptions and defaults', () => {
  const result = generate(page);
  expect(result.symbols).toEqual({
    'sdk/api#Config': {
      properties: { baseUrl: { type: 'string', optional: false } },
    },
    'sdk/api#make': { returns: ['Runtime'] },
    'sdk/runtime#Runtime.batch': {
      parameters: {
        sources: { type: 'string[] | Map<string, string>', optional: false },
        timeout: { type: 'number', optional: true },
      },
      returns: ['string[]', 'Map<string, string>'],
    },
  });
  expect(
    generate(
      page.replace(
        '>Per request.</Param>',
        '>\n    Per\n    request.\n  </Param>'
      )
    )
  ).toEqual(result);
  expect(
    generate(page.replace('Per request.', 'New summary.').replace('100', '200'))
  ).toEqual(result);
  expect(
    generate(page + '\n<SDKReturns from="sdk/api" symbol="make" />\n')
  ).toEqual(result);
  expect(
    generate(header + '<SDKReturns from="sdk/api" symbol="make" />').symbols
  ).toEqual({ 'sdk/api#make': { returns: ['Runtime'] } });
});

it.each([
  ['Runtime.batch', 'Runtime.hidden', /batch.mdx:5:.*Runtime.hidden/],
  ['sdk/runtime', 'bad-entry', /batch.mdx:5:.*public entry/],
  ['name="timeout"', 'name="wrong"', /wrong/],
  ['name="timeout"', 'name="sources"', /Duplicate/],
  ['href="#wait"', 'href="#missing"', /missing/],
  ['name="timeout"', 'name={value}', /literal/],
  ['symbol="Config"', 'symbol="make"', /object type/],
  ['symbol="make"', 'symbol="Config"', /return type/],
  ['SDKReturns', 'SDKReturn', /SDKReturn/],
  ['default="100"', 'default=""', /batch.mdx:7:.*timeout.default/],
  [
    'Per request.',
    '**<SDKReturns from="unknown" symbol="missing" />**',
    /nested/i,
  ],
  ['Per request.', '[*<Param name="hidden">Oops</Param>*](#wait)', /nested/i],
] as const)('rejects %s changed to %s', (from, to, reason) => {
  expect(() => generate(page.replace(from, to))).toThrow(reason);
});

it('discovers documented rows without overrides, and never emits private fields', () => {
  const result = generate(
    header +
      '<SDKParameters from="sdk/api" symbol="hash" />\n\n<SDKProperties from="sdk/api" symbol="Documented" />'
  );
  expect(result.symbols['sdk/api#hash']?.parameters).toEqual({
    text: { type: 'string', optional: false, description: 'Text to hash.' },
    signal: {
      type: 'AbortSignal',
      optional: true,
      description: 'Cancellation signal.',
    },
  });
  expect(result.symbols['sdk/api#Documented']?.properties).toEqual({
    retries: {
      type: 'number',
      optional: true,
      description: 'Retry budget.',
      default: '3',
    },
  });
});

it('accepts partial overrides in any order but still requires descriptions', () => {
  const input =
    header +
    '<SDKParameters from="sdk/api" symbol="hash">\n  <Param name="signal" default="none" />\n</SDKParameters>';
  expect(
    Object.keys(generate(input).symbols['sdk/api#hash']!.parameters!)
  ).toEqual(['text', 'signal']);
  expect(
    generate(
      page.replace(
        /(  <Param name="sources".*\n)(  <Param name="timeout".*\n)/,
        '$2$1'
      )
    )
  ).toEqual(generate(page));
  expect(() =>
    generate(header + '<SDKProperties from="sdk/api" symbol="Config" />')
  ).toThrow(/baseUrl/);
});

it('rejects undocumented parameters and orphaned rows', () => {
  expect(() =>
    generate(page.replace(/^  <Param name="timeout".*\n/m, ''))
  ).toThrow(/timeout/);
  expect(() =>
    generate(header + '<Param name="timeout">Time.</Param>')
  ).toThrow(/Param/);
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
