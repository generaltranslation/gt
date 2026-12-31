import type { HeadingIds } from '../types/index.js';
import { parseMdx } from './mdxAnchorSyntax.js';

export function isValidMdx(
  content: string,
  format: HeadingIds['format'] | undefined
): {
  isValid: boolean;
  error?: string;
} {
  try {
    parseMdx(content, format);
    return { isValid: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { isValid: false, error: errorMessage };
  }
}
