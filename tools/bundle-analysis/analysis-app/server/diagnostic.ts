export async function commandError(whatHappened: string, fix: string) {
  // The capture harness may be measuring a revision without the diagnostics entry.
  const { createDiagnosticMessage } =
    await import('generaltranslation/diagnostics');
  return new Error(
    createDiagnosticMessage({
      source: 'gt-bundle-analysis',
      severity: 'Error',
      whatHappened,
      fix,
    })
  );
}
