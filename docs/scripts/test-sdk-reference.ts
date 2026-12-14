import assert from 'node:assert/strict';
import { createSdkExtractor } from './sdk-facts.ts';
import { parseSdkPage, shouldCheckExample } from './sdk-pages.ts';
import { renderReference } from './sdk-reference.ts';

const header = `---
title: "Batch --- API"
sdk:
  symbol: GTRuntime.batch
  from: generaltranslation/runtime
---

`;
const parameters = `| Parameter | Description | Type | Optional | Default |
| --- | --- | --- | --- | --- |
| [\`sources\`](#sources) | Entries \\| drafts. | | | — |
| [\`timeout\`](#timeout) | Per request. | | | \`100\` |

### \`sources\`

Authored paragraph with \`old\`.

### Time limit [#timeout]
`;
const returns = `## Result [#returns]

Entries stay in order.
`;
const page = header + parameters + '\n' + returns;
assert.equal(parseSdkPage('---\ntitle: Ordinary\n---\n'), undefined);
const guide = '---\ntitle: Guide\nsdk:\n  checkExamples: true\n---\n';
assert.deepEqual(parseSdkPage(guide)?.sdk, { checkExamples: true });
assert.throws(
  () => parseSdkPage(guide.replace('true', '"true"'), 'guide.mdx'),
  /guide.mdx:4:.*sdk.checkExamples/
);
for (const key of ['infer', 'checkExamples', 'unknown']) {
  assert.throws(
    () =>
      parseSdkPage(
        header.replace('  symbol:', `  ${key}: true\n  symbol:`),
        'batch.mdx'
      ),
    new RegExp(`batch.mdx:4:.*sdk.${key}`)
  );
}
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
export declare function make(config: Config): GTRuntime;
const extract = createSdkExtractor(
  new Map([['generaltranslation/runtime', import.meta.filename]])
);
function render(text: string) {
  const parsed = parseSdkPage(text, 'batch.mdx');
  assert(parsed?.sdk.from);
  return renderReference(
    parsed,
    extract(parsed.sdk, parsed.problem),
    parsed.sdk
  );
}
const result = render(page);
assert(
  result.includes(
    'Entries \\| drafts. | `string[] \\| Map<string, string>` | No | —'
  )
);
assert(result.includes('Per request. | `number` | Yes | `100`'));
assert(result.includes('**Type** `number` · **Optional** · **Default** `100`'));
assert(
  result.includes(
    '**Type** `string[]` or `Map<string, string>`\n\nEntries stay in order.'
  )
);
assert(result.includes('Authored paragraph with `old`.'));
assert.equal(render(result), result);
assert.equal(
  render(
    result
      .replaceAll('`number`', '`wrong`')
      .replace(' | Yes |', ' | No |')
      .replace('**Optional**', '**Required**')
  ),
  result
);
assert.equal(
  render(page.replaceAll('\n', '\r\n')),
  result.replaceAll('\n', '\r\n')
);
assert(
  render(header + returns).includes(
    '**Type** `string[]` or `Map<string, string>`'
  )
);
assert(!render(header + parameters).includes('Result'));
const plain = header + '```md\n' + page + '```\n';
assert.equal(render(plain), plain);
assert.throws(
  () => render(page.replace('#timeout)', '#sources)')),
  /overlap|same anchor/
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
  () => render(page.replace('### Time limit [#timeout]', '### Missing')),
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
  () => render(page.replace('| Parameter |', '| Option |')),
  /configuration object/
);
const object = (header + parameters)
  .replace('GTRuntime.batch', 'Config')
  .replace('| Parameter |', '| Property |')
  .replace(/^\| .*Entries.*\n/m, '');
assert(render(object).includes('**Type** `number` · **Optional**'));
assert.throws(
  () => render(object.replace('Property', 'Parameter')),
  /Parameter table/
);
assert.throws(() => render(object + '\n' + returns), /return type/);
const unrelated =
  '## Request options [#request]\n\n| Option | Description | Type | Optional | Default |\n| --- | --- | --- | --- | --- |\n| `signal` | Abort. | `AbortSignal` | Yes | — |\n';
const options =
  object
    .replace('Config', 'make')
    .replace('Property', 'Option')
    .replace('| Option |', '## Client [#config]\n\n| Option |') +
  '\n' +
  unrelated;
assert.throws(() => render(options), /config.*request.*tableAnchor/);
const scoped = options.replace('  symbol:', '  tableAnchor: config\n  symbol:');
assert(render(scoped).endsWith(unrelated));
assert(render(scoped).includes('**Type** `number` · **Optional**'));
assert.throws(
  () => render(scoped.replace('tableAnchor: config', 'tableAnchor: missing')),
  /missing/
);
assert.throws(
  () => render(page.replace('  symbol:', '  returnAnchor: missing\n  symbol:')),
  /missing/
);
