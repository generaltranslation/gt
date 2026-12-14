import assert from 'node:assert/strict';
import { createSdkExtractor } from './sdk-facts.ts';
import { parseSdkPage } from './sdk-pages.ts';
import { renderReference } from './sdk-reference.ts';

const page = `---
title: "Batch --- API"
sdk:
  symbol: GTRuntime.batch
  from: generaltranslation/runtime
  infer: [parameterTypes, optionality, returnType]
---

\`\`\`md
## Returns [#returns]

**Type** \`not a result\`
\`\`\`

| Parameter | Description | Type | Optional | Default |
| --- | --- | --- | --- | --- |
| [\`sources\`](#sources) | Entries \\| drafts. | \`old\` | Yes | — |
| [\`timeout\`](#timeout) | Per request. |  \`old\`  | No | \`100\` |

### \`sources\`

**Type** \`old\` · **Optional**

Authored paragraph with \`old\`.

### \`timeout\`

**Type** \`old\` · **Required** · **Default** \`100\`

## Returns [#returns]

**Type** \`old\`
`;
assert.equal(parseSdkPage('---\ntitle: Ordinary\n---\n'), undefined);
const guide = '---\ntitle: Guide\nsdk:\n  checkExamples: true\n---\n';
assert.deepEqual(parseSdkPage(guide)?.sdk, { checkExamples: true });
assert.throws(
  () => parseSdkPage(guide.replace('true', '"true"'), 'guide.mdx'),
  /guide.mdx:4:.*sdk.checkExamples/
);
assert.throws(
  () =>
    parseSdkPage(page.replace('parameterTypes', 'paramterTypes'), 'batch.mdx'),
  /batch.mdx:6:.*sdk.infer.*parameterTypes/
);
assert.throws(
  () => parseSdkPage(page.replace('  infer:', '  unknown: true\n  infer:')),
  /sdk.unknown/
);
assert.throws(
  () => parseSdkPage(page.replace('parameterTypes', 'returnType')),
  /duplicate/i
);
assert.throws(
  () => parseSdkPage(page.replace('parameterTypes', 'propertyTypes')),
  /returnType/
);

export declare class GTRuntime {
  batch(sources: string[], timeout?: number): string[];
  batch(sources: Map<string, string>, timeout?: number): Map<string, string>;
  private hidden(): void;
}
export type Config = {
  timeout?: number;
  /** @internal */
  debug?: string;
};
const extract = createSdkExtractor(
  new Map([['generaltranslation/runtime', import.meta.filename]])
);
function render(text: string) {
  const parsed = parseSdkPage(text, 'batch.mdx');
  assert(parsed?.sdk.from);
  return renderReference(parsed, extract(parsed.sdk, parsed.problem));
}
const result = render(page);
assert(
  result.includes(
    'Entries \\| drafts. | `string[] \\| Map<string, string>` | No | —'
  )
);
assert(result.includes('Per request. |  `number`  | Yes | `100`'));
assert(result.includes('**Type** `number` · **Optional** · **Default** `100`'));
assert(result.includes('**Type** `string[]` or `Map<string, string>`'));
assert(result.includes('Authored paragraph with `old`.'));
assert(result.includes('**Type** `not a result`'));
assert.equal(render(result), result);
assert.throws(() => render(page.replace('#timeout)', '#sources)')), /overlap/);
assert.throws(
  () => render(page.replace('  infer:', '  returnAnchor: sources\n  infer:')),
  /overlap/
);
const onlyTypes = page.replace(
  'parameterTypes, optionality, returnType',
  'parameterTypes'
);
assert(render(onlyTypes).includes('Per request. |  `number`  | No | `100`'));
assert(render(onlyTypes).endsWith('**Type** `old`\n'));
assert.equal(
  render(page.replaceAll('\n', '\r\n')),
  result.replaceAll('\n', '\r\n')
);
assert.throws(
  () =>
    render(
      page.replace(/(\| \[.*Entries.*\n)(\| \[.*Per request.*\n)/, '$2$1')
    ),
  /order/
);
assert.throws(() => render(page + 'userTokenProvider'), /authentication/);
assert.throws(
  () => render(page.replace(/^\| .*Entries.*\n/m, '')),
  /Undocumented SDK parameters: sources/
);
assert.throws(() => render(page.replace('`sources`', '`oldName`')), /oldName/);
assert.throws(
  () => render(page.replace('### `timeout`', '### Missing')),
  /timeout/
);
assert.throws(
  () => render(page.replace('GTRuntime.batch', 'GTRuntime.hidden')),
  /batch.mdx:4:.*sdk.symbol/
);
assert.throws(
  () =>
    render(
      page.replace('generaltranslation/runtime', 'generaltranslation/api')
    ),
  /batch.mdx:5:.*sdk.from/
);
assert.throws(
  () => render(page.replace('parameterTypes', 'optionTypes')),
  /batch.mdx:6:.*sdk.infer/
);
const onlyReturns =
  page
    .slice(0, page.indexOf('---\n\n') + 3)
    .replace('parameterTypes, optionality, returnType', 'returnType') +
  '\n\n## Result [#returns]\n\n**Type** `old`\n';
assert(
  render(onlyReturns).includes('**Type** `string[]` or `Map<string, string>`')
);
const object = page
  .replace('GTRuntime.batch', 'Config')
  .replace(
    'parameterTypes, optionality, returnType',
    'propertyTypes, optionality'
  )
  .replace('| Parameter |', '| Property |')
  .replace(/^\| .*Entries.*\n/m, '')
  .replace('### `timeout`', '### Time limit [#timeout]');
assert(render(object).includes('**Type** `number` · **Optional**'));
assert(
  render(object.replace('propertyTypes, optionality', 'optionality')).includes(
    '**Type** `old` · **Optional**'
  )
);
assert.throws(
  () => render(object.replace('  infer:', '  returnAnchor: timeout\n  infer:')),
  /returnAnchor/
);
assert.throws(
  () => render(object.replace('propertyTypes', 'parameterTypes')),
  /propertyTypes/
);
