import { resolve } from 'node:path';
import { isRecord, isStringArray } from './json.ts';

import {
  collectDocsFiles,
  validateDocsStructure,
  type StructureFinding,
} from './validate-docs-structure.ts';

const DOCS_ROOT = resolve(import.meta.dirname, '..', 'en-US');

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

function hasFinding(
  findings: readonly StructureFinding[],
  file: string,
  message: string
): boolean {
  return findings.some(
    (finding) => finding.file === file && finding.message.includes(message)
  );
}

function replaceMeta(
  files: ReadonlyMap<string, string>,
  path: string,
  update: (meta: Record<string, unknown>, pages: string[]) => void
): Map<string, string> {
  const copy = new Map(files);
  const parsed: unknown = JSON.parse(copy.get(path) ?? '');
  if (!isRecord(parsed) || !isStringArray(parsed.pages)) {
    throw new TypeError(`${path} must contain a pages array.`);
  }
  update(parsed, parsed.pages);
  copy.set(path, JSON.stringify(parsed));
  return copy;
}

console.log('\nDocumentation structure validator\n');

const repositoryFiles = collectDocsFiles(DOCS_ROOT);

const versions = new Map([
  ['versions.json', JSON.stringify({ stable: 11 })],
  ['meta.json', JSON.stringify({ pages: ['./react'] })],
  [
    'react/meta.json',
    JSON.stringify({ title: 'React', root: true, pages: ['./v11'] }),
  ],
  [
    'react/v11/meta.json',
    JSON.stringify({ title: 'v11', root: 'version', pages: ['./overview'] }),
  ],
  ['react/v11/overview.mdx', '---\ntitle: Overview\n---\n'],
]);
assertEqual(
  validateDocsStructure(versions).length,
  0,
  'accepts a version root'
);
for (const stable of ['11', 0, 11.5, 12]) {
  const invalid = new Map(versions);
  invalid.set('versions.json', JSON.stringify({ stable }));
  assertEqual(
    hasFinding(validateDocsStructure(invalid), 'versions.json', 'stable'),
    true,
    'rejects an invalid or missing stable major: ' + JSON.stringify(stable)
  );
}
const missingRoot = replaceMeta(versions, 'react/v11/meta.json', (meta) => {
  meta.root = true;
});
assertEqual(
  hasFinding(
    validateDocsStructure(missingRoot),
    'react/v11/meta.json',
    'version'
  ),
  true,
  'requires a version root'
);

const mixed = replaceMeta(versions, 'react/meta.json', (_, pages) => {
  pages.push('./notes');
});
mixed.set('react/notes.mdx', '---\ntitle: Notes\n---\n');
assertEqual(
  hasFinding(
    validateDocsStructure(mixed),
    'react/meta.json',
    'Expected a version folder'
  ),
  true,
  'rejects pages alongside version folders'
);
const invalidRoot = replaceMeta(versions, 'react/meta.json', (meta) => {
  meta.root = 'version';
});
assertEqual(
  hasFinding(
    validateDocsStructure(invalidRoot),
    'react/meta.json',
    'Only SDK folders'
  ),
  true,
  'rejects a version root on a product'
);
const noEntry = replaceMeta(versions, 'react/v11/meta.json', (meta) => {
  meta.pages = ['./guides'];
});
assertEqual(
  hasFinding(
    validateDocsStructure(noEntry),
    'react/v11/meta.json',
    'direct entry page'
  ),
  true,
  'requires a direct entry page for switching'
);
const partial = replaceMeta(versions, 'meta.json', (_, pages) => {
  pages.push('./cli');
});
partial.set(
  'cli/meta.json',
  JSON.stringify({ title: 'CLI', root: true, pages: ['./v12'] })
);
partial.set(
  'cli/v12/meta.json',
  JSON.stringify({ title: 'v12', root: 'version', pages: ['./overview'] })
);
partial.set('cli/v12/overview.mdx', '---\ntitle: Overview\n---\n');
assertEqual(
  validateDocsStructure(partial).length,
  0,
  'allows a preview-only section'
);
partial.set('versions.json', JSON.stringify({ stable: 12 }));
assertEqual(
  hasFinding(validateDocsStructure(partial), 'versions.json', 'react/v12'),
  true,
  'rejects promoting a preview missing a previously published section'
);

const staleEntry = replaceMeta(
  repositoryFiles,
  'node/v11/guides/meta.json',
  (_meta, pages) => {
    pages.push('./missing-page');
  }
);
assertEqual(
  hasFinding(
    validateDocsStructure(staleEntry),
    'node/v11/guides/meta.json',
    'Pages entry "./missing-page" does not resolve'
  ),
  true,
  'rejects an unresolved pages entry'
);

const unlistedPage = new Map(repositoryFiles);
unlistedPage.set('node/v11/guides/unlisted.mdx', '');
assertEqual(
  hasFinding(
    validateDocsStructure(unlistedPage),
    'node/v11/guides/meta.json',
    'Navigable child "./unlisted" is missing from pages'
  ),
  true,
  'rejects a page omitted from folder metadata'
);

assertEqual(
  hasFinding(
    validateDocsStructure(repositoryFiles),
    'platform/openapi/meta.json',
    'Pages entry "./reference" does not resolve'
  ),
  false,
  'accepts the generated OpenAPI reference entry'
);

const invalidSdk = new Map(repositoryFiles);
const sdkPage = 'platform/core/v12/reference/api-client.mdx';
invalidSdk.set(
  sdkPage,
  '---\ntitle: Client\nsdk:\n  checkExamples: yes\n---\n'
);
assertEqual(
  hasFinding(validateDocsStructure(invalidSdk), sdkPage, 'sdk.checkExamples'),
  true,
  'rejects invalid SDK metadata without building the SDK'
);

const frontmatterPath = 'node/v11/guides/frontmatter.mdx';
for (const [frontmatter, message] of [
  ['title: "Unclosed', 'Frontmatter must be valid YAML'],
  [
    'description: No title.',
    'Frontmatter must define a non-empty string title',
  ],
  [
    'title: Page\ndescription: [a, b]',
    'Frontmatter description must be a string',
  ],
] as const) {
  const withFrontmatter = replaceMeta(
    repositoryFiles,
    'node/v11/guides/meta.json',
    (_meta, pages) => {
      pages.push('./frontmatter');
    }
  );
  withFrontmatter.set(frontmatterPath, `---\n${frontmatter}\n---\n\nBody.\n`);
  assertEqual(
    hasFinding(
      validateDocsStructure(withFrontmatter),
      frontmatterPath,
      message
    ),
    true,
    `rejects frontmatter: ${message}`
  );
}

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  throw new Error(`${failed} documentation structure validator test(s) failed`);
}
