import assert from 'node:assert/strict';
import { createSdkExtractor } from './sdk-facts.ts';
import { parseSdkPage, shouldCheckExample } from './sdk-pages.ts';
import { collectSdkFacts } from './sdk-reference.ts';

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
  assert(parsed);
  return collectSdkFacts([parsed], extract);
}
const result = generate(page);
assert.deepEqual(
  generate(
    page.replace(
      '>Per request.</Param>',
      '>\n    Per\n    request.\n  </Param>'
    )
  ),
  result
);
assert.deepEqual(result.symbols, {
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
assert.deepEqual(
  generate(page.replace('Per request.', 'New summary.').replace('100', '200')),
  result
);
assert.deepEqual(
  generate(page + '\n<SDKReturns from="sdk/api" symbol="make" />\n'),
  result
);
assert.deepEqual(
  generate(header + '<SDKReturns from="sdk/api" symbol="make" />').symbols,
  { 'sdk/api#make': { returns: ['Runtime'] } }
);
assert.equal(
  parseSdkPage(header + '```mdx\n' + parameters + '```\n'),
  undefined
);
assert.equal(parseSdkPage(header + 'Ordinary prose.'), undefined);
assert.throws(
  () => generate(page.replace('Runtime.batch', 'Runtime.hidden')),
  /batch.mdx:5:.*Runtime.hidden/
);
assert.throws(
  () => generate(page.replace('sdk/runtime', 'bad-entry')),
  /batch.mdx:5:.*public entry/
);
assert.throws(
  () => generate(page.replace('name="timeout"', 'name="wrong"')),
  /wrong/
);
assert.throws(
  () => generate(page.replace('name="timeout"', 'name="sources"')),
  /Duplicate/
);
assert.throws(
  () => generate(page.replace(/^  <Param name="timeout".*\n/m, '')),
  /timeout/
);
assert.throws(
  () => generate(page.replace('href="#wait"', 'href="#missing"')),
  /missing/
);
assert.throws(
  () => generate(page.replace('name="timeout"', 'name={value}')),
  /literal/
);
assert.throws(
  () => generate(page.replace('symbol="Config"', 'symbol="make"')),
  /object type/
);
assert.throws(
  () => generate(page.replace('symbol="make"', 'symbol="Config"')),
  /return type/
);
assert.throws(
  () => generate(page.replace('SDKReturns', 'SDKReturn')),
  /SDKReturn/
);
assert.throws(
  () => generate(header + '<Param name="timeout">Time.</Param>'),
  /Param/
);
assert.throws(
  () =>
    parseSdkPage(
      header.replace('title:', 'sdk: { from: sdk/api, symbol: make }\ntitle:')
    ),
  /sdk/
);
const guide = '---\ntitle: Guide\nsdk:\n  checkExamples: true\n---\n';
assert(parseSdkPage(guide));
assert.throws(
  () => parseSdkPage(guide.replace('true', '"true"'), 'guide.mdx'),
  /guide.mdx:4:.*sdk.checkExamples/
);
assert(
  shouldCheckExample({
    type: 'code',
    lang: 'ts',
    value: '',
    meta: 'title="no-check"',
  })
);
assert(
  !shouldCheckExample({
    type: 'code',
    lang: 'typescript',
    value: '',
    meta: 'title="src/demo.ts" no-check',
  })
);
