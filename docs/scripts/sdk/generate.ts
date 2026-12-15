import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { sdkEntries } from './packages.ts';
import { createSdkExtractor } from './extract.ts';
import { sdkPages } from './pages.ts';
import { collectSdkFacts } from './reference.ts';

const path = resolve(import.meta.dirname, '../../en-US/sdk-facts.json');
try {
  const facts = collectSdkFacts(
    sdkPages(),
    createSdkExtractor(sdkEntries(), [...sdkEntries(true).values()])
  );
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
