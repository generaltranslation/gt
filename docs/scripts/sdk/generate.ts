import { writeFileSync } from 'node:fs';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { sdkEntries } from './packages.ts';
import { createSdkExtractor } from './extract.ts';
import { sdkPages } from './pages.ts';
import { renderSdkPage } from './reference.ts';

try {
  const extract = createSdkExtractor(sdkEntries(), [
    ...sdkEntries(true).values(),
  ]);
  const changes = new Map<string, string>();
  let count = 0;
  for (const page of sdkPages()) {
    if (!page.blocks.length) continue;
    const output = renderSdkPage(page, extract);
    if (output !== page.content) changes.set(page.path, output);
    count++;
  }
  if (changes.size && process.argv.includes('--check')) {
    throw new Error(
      `Stale SDK references. Run pnpm generate:sdk-docs.\n${[...changes.keys()].join('\n')}`
    );
  }
  for (const [path, content] of changes) writeFileSync(path, content);
  process.stdout.write(
    `SDK references: ${count} pages checked, ${changes.size} updated.\n`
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
