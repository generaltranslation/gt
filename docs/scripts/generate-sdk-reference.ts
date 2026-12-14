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
for (const page of sdkPages()) {
  if (!page.sdk.from) continue;
  const facts = extract(page.sdk, page.problem);
  try {
    const updated = renderReference(page, facts);
    if (page.content !== updated) changes.set(page.path, updated);
  } catch (error) {
    throw page.problem(
      ['infer'],
      error instanceof Error ? error.message : String(error)
    );
  }
}

if (process.argv.includes('--check')) {
  if (changes.size) {
    process.stderr.write(
      `Stale SDK reference. Run pnpm generate:sdk-docs:\n${[...changes.keys()].join('\n')}\n`
    );
    process.exitCode = 1;
  }
} else {
  for (const [path, content] of changes) writeFileSync(path, content);
}
