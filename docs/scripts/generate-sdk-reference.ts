import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import core from '../../packages/core/package.json' with { type: 'json' };
import { createSdkExtractor } from './sdk-facts.ts';
import { coreRoot, sdkPages } from './sdk-pages.ts';
import { collectSdkFacts } from './sdk-reference.ts';

const entries = new Map<string, string>();
for (const [path, target] of Object.entries(core.exports)) {
  if (typeof target === 'string' || path.split('/').includes('internal'))
    continue;
  entries.set(
    core.name + path.slice(1),
    resolve(coreRoot, target.import.types)
  );
}
const path = resolve(import.meta.dirname, '../en-US/sdk-facts.json');
try {
  const facts = collectSdkFacts(sdkPages(), createSdkExtractor(entries));
  const output = JSON.stringify(facts, null, 2) + '\n';
  if (!existsSync(path) || readFileSync(path, 'utf8') !== output) {
    if (process.argv.includes('--check'))
      throw new Error(
        'Stale docs/en-US/sdk-facts.json. Run pnpm generate:sdk-docs.'
      );
    writeFileSync(path, output);
    process.stdout.write('Updated docs/en-US/sdk-facts.json\n');
  }
  process.stdout.write(
    `SDK references: ${Object.keys(facts.symbols).length} symbols checked.\n`
  );
} catch (error) {
  const diagnostic = createDiagnosticMessage({
    source: 'gt-docs',
    severity: 'Error',
    whatHappened: 'SDK reference generation failed',
    details: formatDiagnosticErrorDetails(
      error instanceof Error ? error.message : error
    ),
  });
  console.error(diagnostic);
  process.exitCode = 1;
}
