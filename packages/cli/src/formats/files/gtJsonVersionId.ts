import { hashStringSync } from '../../utils/hash.js';

/**
 * The version id of a GTJSON file holding the sorted `hashes`, of which
 * `reviewRequired` effectively require review. Without review it is the
 * legacy key-only hash, which keeps existing projects' version ids stable.
 */
export function gtJsonVersionId(
  hashes: readonly string[],
  reviewRequired: readonly string[]
): string {
  return reviewRequired.length
    ? hashStringSync(
        JSON.stringify(hashes) +
          '\u0000requiresReview\u0000' +
          JSON.stringify(reviewRequired)
      )
    : hashStringSync(JSON.stringify(hashes));
}
