/**
 * Unit tests for the unsafe HTML validator.
 *
 * Usage: node scripts/test-validate-unsafe-html.ts
 */

import { findUnsafeHtml } from './validate-unsafe-html.ts';

let passed = 0;
let failed = 0;

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual === expected) {
    passed++;
    console.log(`  ✅ ${message}`);
  } else {
    failed++;
    console.log(`  ❌ ${message}`);
    console.log(`     Expected: ${JSON.stringify(expected)}`);
    console.log(`     Actual:   ${JSON.stringify(actual)}`);
  }
}

console.log('\nUnsafe HTML validator\n');

const fencedExample = [
  '```html',
  '<script type="module" src="/src/index.ts"></script>',
  '```',
].join('\n');
assertEqual(
  findUnsafeHtml(fencedExample).length,
  0,
  'allows unsafe tag names inside fenced code'
);

assertEqual(
  findUnsafeHtml('Use `<iframe>` to embed another page.').length,
  0,
  'allows unsafe tag names inside inline code'
);

const longerFence = [
  '````html',
  '```',
  '<script src="/example.js"></script>',
  '```',
  '````',
  '<style>body</style>',
].join('\n');
const longerFenceFindings = findUnsafeHtml(longerFence);
assertEqual(
  longerFenceFindings.length,
  1,
  'uses MDX fence parsing instead of a fence-stripping regex'
);
assertEqual(
  longerFenceFindings[0]?.line,
  6,
  'reports the unsafe element after a longer fence'
);

const flowFindings = findUnsafeHtml(
  '<script type="module" src="/src/index.ts"></script>'
);
assertEqual(flowFindings.length, 1, 'blocks an unsafe flow element');
assertEqual(
  flowFindings[0]?.found,
  '<script> elements',
  'reports the unsafe tag name'
);
assertEqual(flowFindings[0]?.line, 1, 'reports the source line');
assertEqual(flowFindings[0]?.column, 1, 'reports the source column');

const inlineFindings = findUnsafeHtml(
  'Before <iframe src="https://example.com"></iframe> after'
);
assertEqual(inlineFindings.length, 1, 'blocks an unsafe inline element');
assertEqual(
  inlineFindings[0]?.found,
  '<iframe> elements',
  'reports an inline tag name'
);
assertEqual(inlineFindings[0]?.column, 8, 'reports an inline source column');

assertEqual(
  findUnsafeHtml('<STYLE>body</STYLE>').length,
  1,
  'matches unsafe element names case-insensitively'
);

assertEqual(
  findUnsafeHtml("&lt;script&gt;alert('example')&lt;/script&gt;").length,
  0,
  'allows escaped text that cannot render as an element'
);

assertEqual(
  findUnsafeHtml("{/* <script>alert('example')</script> */}").length,
  0,
  'allows unsafe tag names inside MDX comments'
);

for (const [source, found, message] of [
  [
    "import { readFileSync } from 'node:fs'",
    'an import or export',
    'an import',
  ],
  ['export const secret = process.env', 'an import or export', 'an export'],
  ['{process.env.SECRET}', 'a {expression}', 'a flow expression'],
  ['The key is {process.env.SECRET}.', 'a {expression}', 'a text expression'],
  [
    '<Tabs items={load()} />',
    'an expression in the items attribute',
    'an attribute expression that is not a string array',
  ],
  ['<Card {...props} />', 'a {...spread} attribute', 'a spread attribute'],
  ['[Run](javascript:alert(1))', 'a javascript: URL', 'a javascript: link'],
  [
    '<a href="java\tscript:alert(1)">Run</a>',
    'a javascript: URL',
    'a javascript: URL in an attribute, with whitespace in the scheme',
  ],
] as const) {
  assertEqual(
    findUnsafeHtml(source)
      .map((finding) => finding.found)
      .join(),
    found,
    `blocks ${message}`
  );
}

for (const [source, message] of [
  ["<Tabs items={['npm', 'pnpm']}>\n</Tabs>", 'a string array attribute'],
  ['{/* A note for editors. */}', 'an MDX comment'],
  ['```html\n<a href="javascript:void(0)">x</a>\n```', 'code in a code block'],
  ['Write `{count}` in the template.', 'braces in inline code'],
] as const) {
  assertEqual(findUnsafeHtml(source).length, 0, `allows ${message}`);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  throw new Error(`${failed} unsafe HTML validator test(s) failed`);
}
