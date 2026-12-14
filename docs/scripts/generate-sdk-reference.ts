import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import core from '../../packages/core/package.json' with { type: 'json' };
import { createSdkExtractor } from './sdk-facts.ts';
import { coreRoot, sdkPages } from './sdk-pages.ts';
import { renderReference } from './sdk-reference.ts';

const entries = new Map<string, string>();
for (const [path, target] of Object.entries(core.exports)) {
  if (typeof target === 'string' || path.split('/').includes('internal'))
    continue;
  entries.set(
    core.name + path.slice(1),
    resolve(coreRoot, target.import.types)
  );
}
const extract = createSdkExtractor(entries);
const changes = new Map<string, string>();
const check = process.argv.includes('--check');
let count = 0;
try {
  for (const page of sdkPages()) {
    if (!page.sdk.from) continue;
    const facts = extract(page.sdk, page.problem);
    try {
      const updated = renderReference(page, facts, page.sdk);
      if (page.content !== updated) changes.set(page.path, updated);
      count++;
    } catch (error) {
      throw page.problem(
        ['symbol'],
        error instanceof Error ? error.message : String(error)
      );
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

if (check && changes.size) {
  console.error(
    `Stale SDK reference. Run pnpm generate:sdk-docs:\n${[...changes.keys()].join('\n')}`
  );
  process.exitCode = 1;
} else {
  for (const [path, content] of changes) {
    writeFileSync(path, content);
    process.stdout.write(`Updated ${path}\n`);
  }
  process.stdout.write(
    `SDK references: ${count} checked, ${changes.size} updated.\n`
  );
}
