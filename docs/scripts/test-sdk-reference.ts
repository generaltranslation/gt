import assert from 'node:assert/strict';
import ts from 'typescript';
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
const declarations = ts
  .createSourceFile(
    'test.d.ts',
    `declare function batch(sources: string[], timeout?: number): string[];
     declare function batch(sources: Map<string, string>, timeout?: number): Map<string, string>;`,
    ts.ScriptTarget.Latest,
    true
  )
  .statements.filter(ts.isFunctionDeclaration);
const render = (text: string) =>
  renderReference(parseSdkPage(text), declarations);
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
assert.throws(() => render(page.replace('optionality', 'unknown')), /infer/);
