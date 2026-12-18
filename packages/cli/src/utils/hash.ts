import crypto from 'crypto';

/**
 * Hashes a string using SHA-256 algorithm.
 * @param {string} string - The string to be hashed.
 * @returns {string} The hashed string.
 */
export function hashStringSync(string: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(string);
  return hash.digest('hex');
}

/** A short hash of text, which the extraction cache keys files and results by. */
export function hashText(text: string): string {
  return hashStringSync(text).slice(0, 16);
}

/**
 * Computes a file content version hash. When the file's effective
 * requiresReview policy is true, the policy is mixed into the hash so
 * review-policy changes produce a new version identity even for unchanged
 * content. A false policy hashes identically to the plain content hash,
 * preserving pre-requiresReview version IDs.
 */
export function hashVersionId(
  content: string,
  requiresReview: boolean
): string {
  return requiresReview
    ? hashStringSync(content + '\u0000requiresReview:true')
    : hashStringSync(content);
}

/** Hashes raw bytes with SHA-256, as the API versions media files. */
export function hashBytesSync(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
