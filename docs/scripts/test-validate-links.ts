/**
 * test-validate-links.ts
 *
 * Unit tests for the link validator utilities.
 * Tests file indexing, heading extraction, link extraction, and validation logic.
 *
 * Usage: node scripts/test-validate-links.ts
 */

import { mkdirSync, writeFileSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import {
  filePathToUrlPath,
  isGeneratedDocPage,
  isGeneratedMachineRoute,
  isMachineRouteCandidate,
  normalizeInternalLink,
  stripFrontmatter,
  stripLocale,
  validateContent,
} from './validate-links.ts';

// ─── Test Harness ───────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed++;
    console.log(`  ✅ ${message}`);
  } else {
    failed++;
    console.log(`  ❌ ${message}`);
  }
}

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

// ─── Setup: Tiny Test Project ───────────────────────────────────────────────

const TEST_DIR = join(import.meta.dirname, '__test_fixtures__');

function setupTestFixtures(): void {
  // Clean up if exists
  if (existsSync(TEST_DIR)) {
    rmSync(TEST_DIR, { recursive: true });
  }

  // Create structure: docs/en-US/lib/...
  mkdirSync(join(TEST_DIR, 'docs', 'en-US', 'next', 'api'), {
    recursive: true,
  });
  mkdirSync(join(TEST_DIR, 'docs', 'en-US', 'next', 'guides'), {
    recursive: true,
  });

  // docs/en-US/next/introduction.mdx
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'introduction.mdx'),
    `---
title: Introduction
description: Intro to gt-next
---

## Getting Started

Some intro content.

### Installation [#install]

Install with npm.

## Usage

Use it like this.
`
  );

  // docs/en-US/next/index.mdx (index file)
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'index.mdx'),
    `---
title: Next.js SDK
---

## Overview

The Next.js SDK overview.
`
  );

  // docs/en-US/next/guides/quickstart.mdx (with links)
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'guides', 'quickstart.mdx'),
    `---
title: Quickstart
---

## Setup

Follow the [introduction](/docs/next/introduction) to get started.

See the [installation section](/docs/next/introduction#install) for details.

Check the [overview](/docs/next) for more.

This is a [broken link](/docs/next/nonexistent).

This has a [bad anchor](/docs/next/introduction#nonexistent-heading).

Same page [anchor](#setup) works.

Same page [broken anchor](#nope) doesn't.

Link with locale [works too](/en-US/docs/next/introduction).

External-looking [link](/pricing) should not be validated.

A reference-style [link][intro] works; one to a [missing page][gone] doesn't.

[intro]: /docs/next/introduction
[gone]: /docs/next/missing-definition
`
  );

  // docs/en-US/next/api/msg.mdx (for anchor tests)
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'api', 'msg.mdx'),
    `---
title: msg
---

## Overview

The msg function.

## Decoding [#decodemsg]

Decode with decodeMsg.
`
  );

  // A page whose frontmatter is not valid MDX, with a rendered card and related links
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'api', 't.mdx'),
    `---
title: "<T>"
related:
  links:
    - /docs/next/introduction
    - /docs/next/missing-related-page
    - /docs/next/missing-related
    - javascript:alert(1)
    - //example.com/some-page
---

## Overview

<Card href="/docs/next/missing-card" title="Missing" />

<Card href="/docs/next/introduction" title="Introduction" />
`
  );

  // A page whose only "broken" link and extra heading sit inside a code example
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'guides', 'examples.mdx'),
    `---
title: Examples
---

## Real Heading

\`\`\`mdx
## Fenced Heading

<Card href="/docs/next/in-a-code-example" />
\`\`\`

A [link to the fenced heading](#fenced-heading) is broken.

A localized link to a [missing page](/en-US/docs/next/missing-localized).
`
  );

  // A page that is not valid MDX
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'guides', 'unclosed.mdx'),
    `---
title: Unclosed
---

<Card title="Never closed">
`
  );

  // Sidebar links to other sections
  writeFileSync(
    join(TEST_DIR, 'docs', 'en-US', 'next', 'meta.json'),
    JSON.stringify(
      {
        title: 'Next.js',
        pages: [
          './introduction',
          '[Guides](/docs/next/guides/quickstart)',
          '[Gone](/docs/next/missing-sidebar)',
          '[Relative](docs/next/introduction)',
          '[Parentheses](docs/next/guide(v2))',
          '[Elsewhere](https://example.com/docs)',
          '[Own site](https://generaltranslation.com/docs/next/missing-absolute)',
        ],
      },
      null,
      2
    )
  );
}

function cleanupTestFixtures(): void {
  if (existsSync(TEST_DIR)) {
    rmSync(TEST_DIR, { recursive: true });
  }
}

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests(): Promise<void> {
  console.log('\n🧪 Running link validator tests...\n');

  // Test 3: Frontmatter stripping
  console.log('\n📋 Test: Frontmatter stripping');
  const contentWithFm = `---
title: Test
description: A test
---

## Real Heading`;

  const stripped = stripFrontmatter(contentWithFm);
  assert(!stripped.includes('title:'), 'Frontmatter content removed');
  assert(stripped.includes('## Real Heading'), 'Real heading preserved');
  assertEqual(
    stripped.split('\n').length,
    contentWithFm.split('\n').length,
    'Line numbers preserved'
  );
  assert(
    !stripFrontmatter(
      '---\ntitle: "The --- separator"\n---\n\n## Real Heading'
    ).includes('separator'),
    'Three dashes inside a value do not end the frontmatter'
  );

  // Test 4: File path to URL path conversion
  console.log('\n📋 Test: File path → URL path');
  assertEqual(
    filePathToUrlPath('docs/en-US/next/introduction.mdx'),
    '/docs/next/introduction',
    'Strips locale and extension'
  );
  assertEqual(
    filePathToUrlPath('docs/en-US/next/index.mdx'),
    '/docs/next',
    'Index file maps to directory'
  );
  assertEqual(
    filePathToUrlPath('docs/en-US/overview/(frameworks)/index.mdx'),
    '/docs/overview',
    'Route groups are not part of the URL'
  );

  // Test 5: Locale stripping
  console.log('\n📋 Test: Locale stripping');
  assertEqual(
    stripLocale('/en-US/docs/next/intro'),
    '/docs/next/intro',
    'Strips en-US'
  );
  assertEqual(
    stripLocale('/docs/next/intro'),
    '/docs/next/intro',
    'No locale to strip'
  );
  assertEqual(
    stripLocale('/fr/docs/next/intro'),
    '/docs/next/intro',
    'Strips fr'
  );

  // Test 6: Same-origin absolute link normalization
  console.log('\n📋 Test: Same-origin absolute links');
  assertEqual(
    normalizeInternalLink(
      'https://generaltranslation.com/docs/next/introduction#install'
    ),
    '/docs/next/introduction#install',
    'Normalizes a same-origin docs URL'
  );
  assertEqual(
    normalizeInternalLink(
      'https://generaltranslation.com/docs/next/introduction?source=blog#install'
    ),
    '/docs/next/introduction#install',
    'Removes a query string and preserves the anchor'
  );
  assertEqual(
    normalizeInternalLink('https://example.com/docs/next/introduction'),
    null,
    'Ignores external docs URLs'
  );

  // Test 7: Generated machine-readable docs routes
  console.log('\n📋 Test: Generated docs routes');
  assert(
    isGeneratedMachineRoute('/docs/react/llms.txt'),
    'Allows a scoped docs index'
  );
  assert(
    isGeneratedMachineRoute('/docs/vue/llms.txt'),
    'Allows the Vue docs index'
  );
  assert(
    isGeneratedMachineRoute('/docs/blood/llms.txt'),
    'Allows the Blood docs index'
  );
  assert(
    isGeneratedMachineRoute('/en-US/docs/platform/openapi/llms-full.txt'),
    'Allows a locale-prefixed OpenAPI bundle'
  );
  assert(
    isGeneratedMachineRoute('/llms-index.txt'),
    'Allows the exhaustive root index'
  );
  assert(
    isGeneratedMachineRoute('/AGENTS.md'),
    'Allows the drop-in agent guide'
  );
  assert(
    isGeneratedMachineRoute('/agent-prompt.md'),
    'Allows the start prompt'
  );
  assert(
    isGeneratedMachineRoute('/openapi.yaml'),
    'Allows the canonical OpenAPI specification'
  );
  assert(isGeneratedMachineRoute('/sitemap.md'), 'Allows the Markdown sitemap');
  assert(
    !isGeneratedMachineRoute('/llms-typo.txt'),
    'Rejects unknown generated docs routes'
  );
  assert(
    isMachineRouteCandidate('/llms-typo.txt'),
    'Recognizes an invalid root machine route for error reporting'
  );
  assert(
    isMachineRouteCandidate('/AGENTS-typo.md'),
    'Recognizes an invalid agent guide route for error reporting'
  );
  assert(
    isMachineRouteCandidate('/sitemap-typo.md'),
    'Recognizes an invalid Markdown sitemap route for error reporting'
  );

  console.log('\n📋 Test: Generated OpenAPI reference pages');
  assert(
    isGeneratedDocPage(
      '/docs/platform/openapi/reference/organizations/list-orgs'
    ),
    'Allows a generated OpenAPI operation page'
  );
  assert(
    !isGeneratedDocPage(
      '/es/docs/platform/openapi/reference/organizations/list-orgs-typo'
    ),
    'Rejects a well-formed operation URL missing from the public OpenAPI navigation'
  );
  assert(
    isGeneratedDocPage(
      '/en-US/docs/platform/openapi/reference/versions/2026-03-06.v1/projects/create-project'
    ),
    'Allows a locale-prefixed versioned OpenAPI operation page'
  );
  assert(
    !isGeneratedDocPage('/docs/platform/openapi/reference/organizations'),
    'Rejects a reference URL without an operation page'
  );
  assert(
    !isGeneratedDocPage(
      '/docs/platform/openapi/reference/versions/latest/projects/create-project'
    ),
    'Rejects a reference URL with a malformed version'
  );
  assert(
    !isGeneratedDocPage('/docs/platform/openapi/reference/llms-typo.txt') &&
      isMachineRouteCandidate('/docs/platform/openapi/reference/llms-typo.txt'),
    'Reports an unknown machine route under the reference pages'
  );

  // Test 8: Validation of a fixture tree
  console.log('\n📋 Test: Fixture validation');
  setupTestFixtures();

  try {
    const { fileCount, errors } = validateContent(TEST_DIR);
    const found = errors
      .map((error) => `${error.file.split('/').pop()} ${error.link}`)
      .sort();
    assertEqual(fileCount, 7, 'Indexes every fixture page');
    assertEqual(
      JSON.stringify(found),
      JSON.stringify(
        [
          // A fenced heading is not an anchor; the fenced card is not a link.
          'examples.mdx #fenced-heading',
          'examples.mdx /en-US/docs/next/missing-localized',
          'meta.json /docs/next/missing-absolute',
          'meta.json /docs/next/missing-sidebar',
          // A sidebar link to another site is not checked.
          'meta.json docs/next/guide(v2)',
          'meta.json docs/next/introduction',
          'quickstart.mdx #nope',
          'quickstart.mdx /docs/next/introduction#nonexistent-heading',
          'quickstart.mdx /docs/next/missing-definition',
          'quickstart.mdx /docs/next/nonexistent',
          't.mdx /docs/next/missing-card',
          't.mdx /docs/next/missing-related',
          't.mdx //example.com/some-page',
          't.mdx /docs/next/missing-related-page',
          't.mdx javascript:alert(1)',
          // The page is not valid MDX, so it has no link to report.
          'unclosed.mdx ',
        ].sort()
      ),
      'Reports exactly the broken links, anchors, cards, related pages, sidebar links and pages that do not parse'
    );
    assertEqual(
      errors.find((error) => error.link === '/docs/next/missing-related')?.line,
      7,
      'Reports a related link at its own frontmatter line'
    );
    const root = join(TEST_DIR, 'docs', 'en-US');
    const react = join(root, '(frameworks)', 'react');
    for (const version of ['v11', 'v12']) {
      const dir = join(react, version);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'meta.json'),
        JSON.stringify({ root: 'version', pages: ['./overview'] })
      );
      writeFileSync(join(dir, 'overview.mdx'), '# Overview');
    }
    writeFileSync(join(root, 'versions.json'), JSON.stringify({ stable: 11 }));
    writeFileSync(
      join(react, 'v12', 'links.mdx'),
      [
        '[same](/docs/react/v12/overview)',
        '[other](/es/docs/react/v11/overview)',
        '[floating](/docs/react/overview)',
        '[index](/docs/react/v12/llms.txt)',
      ].join('\n')
    );
    writeFileSync(
      join(root, 'hub.mdx'),
      [
        '[stable](/docs/react/overview)',
        '[pinned](/docs/react/v11/overview)',
        '[preview](/es/docs/react/v12/overview)',
      ].join('\n')
    );
    assertEqual(
      validateContent(TEST_DIR)
        .errors.filter(
          (e) => e.file.endsWith('links.mdx') || e.file.endsWith('hub.mdx')
        )
        .map((e) => e.link)
        .sort()
        .join(','),
      '/docs/react/overview,/docs/react/v11/overview,/es/docs/react/v11/overview,/es/docs/react/v12/overview',
      'route groups do not change stable aliases or version pins'
    );
  } finally {
    cleanupTestFixtures();
  }

  // Summary
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  } else {
    console.log('✅ All tests passed!\n');
  }
}

runTests().catch((err) => {
  console.error('Test runner error:', err);
  process.exit(1);
});
