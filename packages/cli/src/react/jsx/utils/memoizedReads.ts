import {
  captureReads,
  noteCrossFileRead,
  replayReads,
  type RecordedRead,
} from './crossFileReads.js';

/** What reading a function or value from another file reported. */
type Reports = {
  errors: string[];
  warnings: string[];
  skippedFiles: string[];
  unwrappedExpressions: string[];
  unreadFiles: string[];
};

/** A read of another file, what it reported and the files it read, which every later caller reports again. */
export type MemoizedRead<T> = {
  value: T;
  reports: Reports;
  reads: RecordedRead[];
};

/** The collectors a read reports into. */
export type ReadOutputs = {
  errors: string[];
  warnings: Set<string>;
  skippedFiles: string[];
  unwrappedExpressions: string[];
};

/** Files a derived value was to be read from that could not be read or parsed, until the scan takes them. */
const unreadFiles = new Set<string>();

/** The unread files of each read in progress, innermost last. */
const recordingUnread: string[][] = [];

/** Counts the recursion guards that cut a read short, whose result then depends on its callers. */
let guardHits = 0;

/** Records a file whose values are missing from a message, for the scan to name as skipped. */
export function recordUnreadFile(file: string): void {
  noteCrossFileRead();
  unreadFiles.add(file);
  recordingUnread.at(-1)?.push(file);
}

/** The files recorded since the last call. */
export function takeUnreadFiles(): string[] {
  const files = [...unreadFiles];
  unreadFiles.clear();
  return files;
}

/** Notes that a recursion guard returned early, so the reads in progress are not memoized. */
export function noteGuardHit(): void {
  guardHits++;
}

/**
 * Gives what `read` gives for `key`, reading once. Every call reports into
 * `outputs` what the read reported, so a caller's result does not depend on
 * which file called first. A read that a recursion guard cut short depends
 * on its callers, so it is not kept.
 */
export function memoizedRead<T>(
  cache: Map<string, MemoizedRead<T>>,
  key: string,
  outputs: Partial<ReadOutputs>,
  read: (outputs: ReadOutputs) => T
): T {
  let memo = cache.get(key);
  if (memo) {
    noteCrossFileRead();
    replayReads(memo.reads);
  } else {
    const recorded: ReadOutputs = {
      errors: [],
      warnings: new Set(),
      skippedFiles: [],
      unwrappedExpressions: [],
    };
    const unread: string[] = [];
    const guardHitsBefore = guardHits;
    recordingUnread.push(unread);
    let captured: { value: T; reads: RecordedRead[] };
    try {
      captured = captureReads(() => read(recorded));
    } finally {
      recordingUnread.pop();
    }
    memo = {
      value: captured.value,
      reads: captured.reads,
      reports: {
        errors: recorded.errors,
        warnings: [...recorded.warnings],
        skippedFiles: recorded.skippedFiles,
        unwrappedExpressions: recorded.unwrappedExpressions,
        unreadFiles: unread,
      },
    };
    if (guardHits === guardHitsBefore) cache.set(key, memo);
  }
  const {
    errors,
    warnings,
    skippedFiles,
    unwrappedExpressions,
    unreadFiles: unread,
  } = memo.reports;
  outputs.errors?.push(...errors);
  for (const warning of warnings) outputs.warnings?.add(warning);
  outputs.skippedFiles?.push(...skippedFiles);
  outputs.unwrappedExpressions?.push(...unwrappedExpressions);
  for (const file of unread) recordUnreadFile(file);
  return memo.value;
}
