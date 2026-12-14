import assert from 'node:assert/strict';
import ts from 'typescript';
import { renderReference } from './sdk-reference.ts';

const example = `## Overview [#overview]

\`\`\`text title="Signature"
old
\`\`\`

Authored paragraph.

| Parameter | Description | Type | Optional | Default |
| --- | --- | --- | --- | --- |
| [\`sources\`](#sources) | Entries. | \`stale\` | Yes | — |
| [\`timeout\`](#timeout) | Per request. | \`stale\` | No | \`100\` |

### \`sources\`

**Type** \`stale\` · **Optional**

### \`timeout\`

**Type** \`stale\` · **Required** · **Default** \`100\`

## Returns [#returns]

**Type** \`stale\`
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
const render = (text: string) => renderReference(text, declarations);
const result = render(example);
assert(result.includes('batch(sources: string[], timeout?: number): string[]'));
assert(
  result.includes(
    'batch(sources: Map<string, string>, timeout?: number): Map<string, string>'
  )
);
assert(
  result.includes('Entries. | `string[] \\| Map<string, string>` | No | —')
);
assert(result.includes('Per request. | `number` | Yes | `100`'));
assert(result.includes('**Type** `number` · **Optional** · **Default** `100`'));
assert(result.includes('**Type** `string[]` or `Map<string, string>`'));
assert(result.includes('Authored paragraph.'));
assert.equal(render(result), result);
assert.throws(() => render(example + 'userTokenProvider'), /authentication/);
assert.throws(
  () => render(example.replace(/^\| \[.sources.*\n/m, '')),
  /Undocumented SDK parameters: sources/
);
assert.throws(() => render(example + example), /signature block/);
assert.throws(
  () => render(example.replace('`sources`', '`oldName`')),
  /oldName/
);
assert.throws(
  () => render(example.replace('Signature', 'Example')),
  /signature/
);
