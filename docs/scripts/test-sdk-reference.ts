import assert from 'node:assert/strict';
import ts from 'typescript';
import { renderReference } from './sdk-reference.ts';

const template = `<SDKParameters from="generaltranslation/runtime" symbol="GTRuntime.batch" />

## Parameters

<SDKField name="sources" summary="Entries." />

Authored paragraph.

<SDKField name="timeout" summary="Per request." default="\`100\`" />

## Returns

<SDKReturns />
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
const result = render(template);
assert(
  result.includes('Entries. | `string[] \\| Map<string, string>` | No | —')
);
assert(result.includes('Per request. | `number` | Yes | `100`'));
assert(result.includes('**Type** `number` · **Optional** · **Default** `100`'));
assert(result.includes('**Type** `string[]` or `Map<string, string>`'));
assert(result.includes('Authored paragraph.'));
assert.doesNotMatch(result, /<SDK|batch\(/);
assert.throws(() => render(template + 'userTokenProvider'), /authentication/);
assert.throws(
  () => render(template.replace(/^<SDKField name="sources".*$/m, '')),
  /Undocumented SDK parameters: sources/
);
assert.throws(
  () => render(template.replace('"sources"', '"oldName"')),
  /oldName/
);
assert.throws(
  () => render(template.replace('<SDKReturns />', '')),
  /return type/
);
