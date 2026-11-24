import {
  createUnresolvedNextVersionError,
  createUnresolvedReactVersionError,
} from '../errors/createErrors';
import {
  AFTER_PRODUCTION_COMPILE_SUPPORT,
  BABEL_PLUGIN_SUPPORT,
  LOCALE_REFRESH_SUPPORT,
  ROOT_PARAM_STABILITY,
  STABLE_TURBO_CONFIG_VERSION,
  SWC_PLUGIN_CURRENT_ABI_SUPPORT,
  SWC_PLUGIN_CURRENT_WASM,
  SWC_PLUGIN_LEGACY_WASM,
  SWC_PLUGIN_SUPPORT,
} from './constants';
import { nodeRequire } from './nodeCompat';

/**
 * Get the next version of the package.
 */
function getPackageVersion(packageName: string): string {
  const packageJsonPath = `${packageName}/package.json`;

  try {
    const resolvedPackageJsonPath = nodeRequire.resolve(packageJsonPath, {
      paths: [process.cwd()],
    });
    return nodeRequire(resolvedPackageJsonPath).version;
  } catch (_error) {
    return nodeRequire(packageJsonPath).version;
  }
}

function getNextVersion(): string {
  try {
    return getPackageVersion('next');
  } catch (error) {
    throw new Error(createUnresolvedNextVersionError(error as Error));
  }
}

/**
 * Get the react version of the package.
 * I am wary of dynamic imports
 */
function getReactVersion(): string {
  try {
    return getPackageVersion('react');
  } catch (error) {
    throw new Error(createUnresolvedReactVersionError(error as Error));
  }
}

/**
 * Compare two package versions.
 *
 * @param a - The first version.
 * @param b - The second version.
 * @returns True if a is greater than or equal to b, false otherwise.
 */
function comparePackageVersion(a: string, b: string): boolean {
  const aParts = a.split('.');
  const bParts = b.split('.');

  for (let i = 0; i < aParts.length; i++) {
    const aPart = Number(aParts[i]) || 0;
    const bPart = Number(bParts[i]) || 0;

    if (aPart > bPart) {
      return true;
    } else if (aPart < bPart) {
      return false;
    }
  }

  // If all parts are equal, return true
  return true;
}

/**
 * Starting at version next@15.3.0 experimental field in turbo config was deprecated.
 * Shout out to next-intl: https://github.com/amannn/next-intl/pull/1850
 */
export const turboConfigStable = comparePackageVersion(
  getNextVersion(),
  STABLE_TURBO_CONFIG_VERSION
);

export type RootParam = 'unsupported' | 'unstable' | 'experimental' | 'stable';

/**
 * Classify the stability of root params for a Next.js version.
 *
 * @param nextVersion - The Next.js version to classify.
 * @returns The root params stability tier for the supplied version.
 */
export function getRootParamStability(nextVersion: string): RootParam {
  // Check stable before experimental because each threshold is a lower bound.
  if (comparePackageVersion(nextVersion, ROOT_PARAM_STABILITY.stable)) {
    return 'stable';
  }

  if (comparePackageVersion(nextVersion, ROOT_PARAM_STABILITY.experimental)) {
    return 'experimental';
  }

  if (comparePackageVersion(nextVersion, ROOT_PARAM_STABILITY.unstable)) {
    return 'unstable';
  }

  return 'unsupported';
}

export const rootParamStability = getRootParamStability(getNextVersion());

export const swcPluginCompatible = comparePackageVersion(
  getNextVersion(),
  SWC_PLUGIN_SUPPORT
);

function compareIdentifiers(a: string[], b: string[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    if (a[i] === b[i]) continue;
    const aNumeric = /^\d+$/.test(a[i]);
    const bNumeric = /^\d+$/.test(b[i]);
    if (aNumeric && bNumeric) return Number(a[i]) - Number(b[i]);
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Compare two versions with semver precedence, where a prerelease sorts before its release.
 *
 * @param a - The first version.
 * @param b - The second version.
 * @returns True if a is greater than or equal to b, false otherwise.
 */
function comparePrereleaseVersion(a: string, b: string): boolean {
  const [aRelease, ...aPrerelease] = a.split('+')[0].split('-');
  const [bRelease, ...bPrerelease] = b.split('+')[0].split('-');
  const releaseDifference = compareIdentifiers(
    aRelease.split('.'),
    bRelease.split('.')
  );
  if (releaseDifference !== 0) return releaseDifference > 0;
  if (!aPrerelease.length) return true;
  if (!bPrerelease.length) return false;
  return (
    compareIdentifiers(
      aPrerelease.join('-').split('.'),
      bPrerelease.join('-').split('.')
    ) >= 0
  );
}

/**
 * Pick the SWC plugin build whose swc_core ABI matches a Next.js version.
 *
 * @param nextVersion - The installed Next.js version.
 * @returns The wasm file name, relative to the gt-next dist directory.
 */
export function getSwcPluginWasmFileName(nextVersion: string): string {
  return comparePrereleaseVersion(nextVersion, SWC_PLUGIN_CURRENT_ABI_SUPPORT)
    ? SWC_PLUGIN_CURRENT_WASM
    : SWC_PLUGIN_LEGACY_WASM;
}

export const swcPluginWasmFileName = getSwcPluginWasmFileName(getNextVersion());

// disable babel plugin if using react <= 16
export const babelPluginCompatible = comparePackageVersion(
  getReactVersion(),
  BABEL_PLUGIN_SUPPORT
);

// Older refresh reducers can retain a stale layout after middleware redirects.
// Related refresh/redirect issue: https://github.com/vercel/next.js/issues/65970
export const localeRefreshSupported = comparePackageVersion(
  getNextVersion(),
  LOCALE_REFRESH_SUPPORT
);

export const afterProductionCompileSupported = comparePackageVersion(
  getNextVersion(),
  AFTER_PRODUCTION_COMPILE_SUPPORT
);
