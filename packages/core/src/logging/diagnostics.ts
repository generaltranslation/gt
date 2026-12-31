export type DiagnosticSeverity = 'Error' | 'Warning';

/**
 * Text slots follow the five-part error message model:
 * what happened, reassurance, why it happened, how to fix it, and a way out.
 * Clauses that are combined into another sentence should use their intended
 * in-sentence casing.
 */
export type DiagnosticMessageInput = {
  /** Caller prefix, such as a package or subsystem name. */
  source?: string;
  /** Severity label appended to the prefix. */
  severity?: DiagnosticSeverity;
  /** Main explanation of the issue. */
  whatHappened: string;
  /** Statement of what remained safe or unchanged. */
  reassurance?: string;
  /** Cause joined to `whatHappened` with "because". */
  why?: string;
  /** Primary corrective action. */
  fix?: string;
  /** Alternative action or fallback behavior. */
  wayOut?: string;
  /** Additional diagnostic context; string arrays join with ", ". */
  details?: string | string[];
  /** Documentation URL appended after "Learn more: ". */
  docsUrl?: string;
};

function ensureSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return /[.!?)]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function stripSentence(text: string): string {
  const trimmed = text.trim();
  let end = trimmed.length;
  while (end > 0) {
    const char = trimmed[end - 1];
    if (char !== '.' && char !== '!' && char !== '?') break;
    end -= 1;
  }
  return trimmed.slice(0, end);
}

function formatDetails(details: string | string[] | undefined): string {
  if (!details) return '';
  const detailText = Array.isArray(details) ? details.join(', ') : details;
  if (!detailText.trim()) return '';
  return ensureSentence(`Details: ${detailText}`);
}

/**
 * Converts an unknown thrown value into text suitable for diagnostic `details`.
 *
 * @param error - Unknown thrown value to convert into a string.
 * @returns `undefined` when `error` is `null` or `undefined`; otherwise `String(error)`.
 */
export function formatDiagnosticErrorDetails(
  error: unknown
): string | undefined {
  if (error == null) return undefined;
  return String(error);
}

export function createDiagnosticMessage({
  source,
  severity,
  whatHappened,
  reassurance,
  why,
  fix,
  wayOut,
  details,
  docsUrl,
}: DiagnosticMessageInput): string {
  const prefix = source
    ? severity
      ? `${source} ${severity}:`
      : `${source}:`
    : severity
      ? `${severity}:`
      : '';
  const whatAndWhy = why
    ? `${stripSentence(whatHappened)} because ${stripSentence(why)}`
    : whatHappened;
  const shouldCombineWayOut =
    !!fix && !!wayOut && /^[a-z]/.test(stripSentence(wayOut));
  const fixAndWayOut = shouldCombineWayOut
    ? `${stripSentence(fix)}, or ${stripSentence(wayOut)}`
    : fix;
  const messageParts = [
    whatAndWhy,
    reassurance,
    fixAndWayOut,
    shouldCombineWayOut ? undefined : wayOut,
    formatDetails(details),
  ]
    .filter((part): part is string => !!part)
    .map(ensureSentence);

  if (docsUrl) {
    messageParts.push(`Learn more: ${docsUrl}`);
  }

  const message = messageParts.join(' ');
  return prefix ? `${prefix} ${message}` : message;
}
