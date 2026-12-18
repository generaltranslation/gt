import { Libraries } from '../../types/libraries.js';
import { resolveGtDependency } from './resolveGtDependency.js';

/**
 * Parse requirements.txt for GT dependencies.
 * Each line is a package specification: package[extras]>=version
 */
export function matchRequirementsTxtDependency(
  content: string
): typeof Libraries.GT_FLASK | typeof Libraries.GT_FASTAPI | null {
  const lines = content.split('\n');
  for (const line of lines) {
    const [uncommented = ''] = line.split('#');
    const trimmed = uncommented.trim();
    if (!trimmed || trimmed.startsWith('-')) continue;
    // Extract package name before version specifiers, extras, or markers
    const [pkgSpec = ''] = trimmed.split(/[><=!~;@\s[]/);
    const pkgName = pkgSpec.trim();
    if (pkgName) {
      const result = resolveGtDependency(pkgName);
      if (result) return result;
    }
  }
  return null;
}
