import {
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_COOKIE_NAME,
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_HEADERS_PREFIX,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_LOCALE_HEADER,
  DEFAULT_SLOTS_CACHE_CONTROL,
  HASH_TOKEN_PATTERN,
  LOCALE_TOKEN_PATTERN,
} from '../core/constants.js';
import { hasControlCharacter } from '../core/routing.js';
import { stripSlashes } from '../core/slashes.js';
import type {
  AssetStore,
  GTChunkEntry,
  GTChunkLocaleEntry,
  GTLiveSwitchConfig,
  GTRouting,
  GTSpliceManifest,
  GTSpliceManifestInput,
  HeaderLocation,
  ManifestValidationIssue,
  ManifestValidationResult,
  MaybePromise,
} from '../core/types.js';

const HEADER_LOCATIONS: readonly HeaderLocation[] = [
  'first-line',
  'line-start',
];
const ROUTINGS: readonly GTRouting[] = ['cookie', 'path', 'header', 'custom'];
const HTTP_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const JS_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const UNSAFE_PATH_ESCAPE = /%(?:00|2f|5c)/i;
const MALFORMED_PERCENT = /%(?![0-9A-Fa-f]{2})/;
const ENCODED_DOT = /%2e/gi;

type Issues = ManifestValidationIssue[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describePathProblem(value: string): string | undefined {
  if (!value.startsWith('/')) return 'must start with "/"';
  if (hasControlCharacter(value)) return 'must not contain control characters';
  if (/[\\?#]/.test(value)) return 'must not contain "\\", "?" or "#"';
  if (value.includes('//')) return 'must not contain empty segments ("//")';
  if (MALFORMED_PERCENT.test(value) || UNSAFE_PATH_ESCAPE.test(value)) {
    return 'must not contain malformed or encoded separator escapes';
  }
  for (const segment of value.split('/')) {
    const decoded = segment.replace(ENCODED_DOT, '.');
    if (decoded === '.' || decoded === '..') {
      return 'must not contain "." or ".." segments';
    }
  }
  return undefined;
}

function readPath(
  value: unknown,
  path: string,
  issues: Issues
): string | undefined {
  if (typeof value !== 'string') {
    issues.push({ path, message: 'must be a string' });
    return undefined;
  }
  const problem = describePathProblem(value);
  if (problem !== undefined) {
    issues.push({ path, message: problem });
    return undefined;
  }
  return value;
}

function readPrefix(
  value: unknown,
  fallback: string,
  path: string,
  issues: Issues
): string | undefined {
  if (value === undefined) return fallback;
  const prefix = readPath(value, path, issues);
  if (prefix === undefined) return undefined;
  if (prefix === '/' || prefix.endsWith('/')) {
    issues.push({ path, message: 'must not end with "/"' });
    return undefined;
  }
  return prefix;
}

function overlaps(left: string, right: string): boolean {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function readString(
  value: unknown,
  fallback: string,
  path: string,
  issues: Issues,
  pattern?: RegExp
): string | undefined {
  if (value === undefined) return fallback;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    hasControlCharacter(value) ||
    (pattern !== undefined && !pattern.test(value))
  ) {
    issues.push({ path, message: 'must be a valid non-empty string' });
    return undefined;
  }
  return value;
}

function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  path: string,
  issues: Issues
): T | undefined {
  if (value === undefined) return fallback;
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    issues.push({
      path,
      message: `must be one of ${allowed.map((option) => `"${option}"`).join(', ')}`,
    });
  }
  return match;
}

function readLocale(
  value: unknown,
  path: string,
  issues: Issues
): string | undefined {
  if (typeof value !== 'string' || !LOCALE_TOKEN_PATTERN.test(value)) {
    issues.push({ path, message: 'must be a valid locale token' });
    return undefined;
  }
  return value;
}

function readLiveSwitch(
  value: unknown,
  chunkPrefix: string,
  issues: Issues
): GTLiveSwitchConfig | null | undefined {
  if (value === undefined || value === null || value === false) return null;
  if (!isRecord(value)) {
    issues.push({ path: 'liveSwitch', message: 'must be an object or null' });
    return undefined;
  }
  const callee = readString(
    value.callee,
    DEFAULT_LIVE_SWITCH_CALLEE,
    'liveSwitch.callee',
    issues,
    JS_IDENTIFIER
  );
  const slotsPrefix = readPrefix(
    value.slotsPrefix,
    `${chunkPrefix}/slots`,
    'liveSwitch.slotsPrefix',
    issues
  );
  const switchPath = readPrefix(
    value.switchPath,
    `${chunkPrefix}/switch`,
    'liveSwitch.switchPath',
    issues
  );
  let maxBatch: number | undefined = DEFAULT_LIVE_SWITCH_MAX_BATCH;
  if (value.maxBatch !== undefined) {
    if (
      typeof value.maxBatch === 'number' &&
      Number.isSafeInteger(value.maxBatch) &&
      value.maxBatch > 0
    ) {
      maxBatch = value.maxBatch;
    } else {
      issues.push({
        path: 'liveSwitch.maxBatch',
        message: 'must be a positive integer',
      });
      maxBatch = undefined;
    }
  }
  const slotsCacheControl = readString(
    value.slotsCacheControl,
    DEFAULT_SLOTS_CACHE_CONTROL,
    'liveSwitch.slotsCacheControl',
    issues
  );
  if (
    slotsPrefix !== undefined &&
    switchPath !== undefined &&
    overlaps(slotsPrefix, switchPath)
  ) {
    issues.push({
      path: 'liveSwitch.switchPath',
      message: 'must not overlap liveSwitch.slotsPrefix',
    });
  }
  if (
    callee === undefined ||
    slotsPrefix === undefined ||
    switchPath === undefined ||
    maxBatch === undefined ||
    slotsCacheControl === undefined
  ) {
    return undefined;
  }
  return { callee, slotsPrefix, switchPath, maxBatch, slotsCacheControl };
}

function readChunkLocales(
  value: unknown,
  path: string,
  knownLocales: ReadonlySet<string>,
  headersPrefix: string | undefined,
  issues: Issues
): Record<string, GTChunkLocaleEntry> {
  const locales: Record<string, GTChunkLocaleEntry> = {};
  if (!isRecord(value)) {
    issues.push({ path, message: 'must be an object' });
    return locales;
  }
  for (const [locale, entry] of Object.entries(value)) {
    const entryPath = `${path}.${locale}`;
    if (!LOCALE_TOKEN_PATTERN.test(locale)) {
      issues.push({ path: entryPath, message: 'must be a valid locale token' });
      continue;
    }
    if (!knownLocales.has(locale)) {
      issues.push({
        path: entryPath,
        message: 'must be listed in locales or be defaultLocale',
      });
    }
    if (!isRecord(entry)) {
      issues.push({ path: entryPath, message: 'must be an object' });
      continue;
    }
    let valid = true;
    if (
      typeof entry.hash !== 'string' ||
      !HASH_TOKEN_PATTERN.test(entry.hash)
    ) {
      issues.push({
        path: `${entryPath}.hash`,
        message: 'must be a valid hash token',
      });
      valid = false;
    }
    const headerFile = readPath(
      entry.headerFile,
      `${entryPath}.headerFile`,
      issues
    );
    if (headerFile === undefined) {
      valid = false;
    } else if (
      headersPrefix !== undefined &&
      (!headerFile.startsWith(`${headersPrefix}/`) ||
        headerFile.length === headersPrefix.length + 1)
    ) {
      issues.push({
        path: `${entryPath}.headerFile`,
        message: `must be a file under "${headersPrefix}/"`,
      });
      valid = false;
    }
    if (valid && typeof entry.hash === 'string' && headerFile !== undefined) {
      locales[locale] = { hash: entry.hash, headerFile };
    }
  }
  return locales;
}

export function validateManifest(input: unknown): ManifestValidationResult {
  const issues: Issues = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '', message: 'must be an object' }] };
  }

  if (input.version !== 1) {
    issues.push({ path: 'version', message: 'must be 1' });
  }
  const defaultLocale = readLocale(
    input.defaultLocale,
    'defaultLocale',
    issues
  );

  const locales: string[] = [];
  if (Array.isArray(input.locales)) {
    const seen = new Set<string>();
    input.locales.forEach((value: unknown, index) => {
      const locale = readLocale(value, `locales[${index}]`, issues);
      if (locale === undefined) return;
      if (seen.has(locale.toLowerCase())) {
        issues.push({ path: `locales[${index}]`, message: 'is a duplicate' });
        return;
      }
      seen.add(locale.toLowerCase());
      locales.push(locale);
    });
  } else {
    issues.push({ path: 'locales', message: 'must be an array' });
  }
  const knownLocales = new Set(locales);
  if (defaultLocale !== undefined) knownLocales.add(defaultLocale);

  const chunkPrefix = readPrefix(
    input.chunkPrefix,
    DEFAULT_CHUNK_PREFIX,
    'chunkPrefix',
    issues
  );
  const headersPrefix = readPrefix(
    input.headersPrefix,
    DEFAULT_HEADERS_PREFIX,
    'headersPrefix',
    issues
  );
  if (
    chunkPrefix !== undefined &&
    headersPrefix !== undefined &&
    overlaps(chunkPrefix, headersPrefix)
  ) {
    issues.push({
      path: 'headersPrefix',
      message: 'must not overlap chunkPrefix',
    });
  }

  const headerDeclaration = readString(
    input.headerDeclaration,
    DEFAULT_HEADER_DECLARATION,
    'headerDeclaration',
    issues
  );
  const headerLocation = readEnum(
    input.headerLocation,
    HEADER_LOCATIONS,
    'first-line',
    'headerLocation',
    issues
  );
  const routing = readEnum(
    input.routing,
    ROUTINGS,
    'cookie',
    'routing',
    issues
  );
  const cookieName = readString(
    input.cookieName,
    DEFAULT_COOKIE_NAME,
    'cookieName',
    issues,
    HTTP_TOKEN
  );
  let enableI18nCookieName: string | null | undefined = null;
  if (
    input.enableI18nCookieName !== undefined &&
    input.enableI18nCookieName !== null
  ) {
    enableI18nCookieName = readString(
      input.enableI18nCookieName,
      '',
      'enableI18nCookieName',
      issues,
      HTTP_TOKEN
    );
  }
  const localeHeader = readString(
    input.localeHeader,
    DEFAULT_LOCALE_HEADER,
    'localeHeader',
    issues,
    HTTP_TOKEN
  );

  const liveSwitch =
    chunkPrefix === undefined
      ? undefined
      : readLiveSwitch(input.liveSwitch, chunkPrefix, issues);
  if (liveSwitch && headersPrefix !== undefined) {
    if (overlaps(liveSwitch.slotsPrefix, headersPrefix)) {
      issues.push({
        path: 'liveSwitch.slotsPrefix',
        message: 'must not overlap headersPrefix',
      });
    }
    if (overlaps(liveSwitch.switchPath, headersPrefix)) {
      issues.push({
        path: 'liveSwitch.switchPath',
        message: 'must not overlap headersPrefix',
      });
    }
  }

  const chunks: Record<string, GTChunkEntry> = {};
  const slotsById = new Map<string, number>();
  if (isRecord(input.chunks)) {
    for (const [file, value] of Object.entries(input.chunks)) {
      const path = `chunks["${file}"]`;
      const problem = describePathProblem(file);
      if (problem !== undefined) {
        issues.push({ path, message: `key ${problem}` });
        continue;
      }
      if (headersPrefix !== undefined && overlaps(file, headersPrefix)) {
        issues.push({ path, message: 'key must not be under headersPrefix' });
        continue;
      }
      if (chunkPrefix !== undefined && overlaps(file, chunkPrefix)) {
        issues.push({ path, message: 'key must not be under chunkPrefix' });
        continue;
      }
      if (!isRecord(value)) {
        issues.push({ path, message: 'must be an object' });
        continue;
      }
      const chunkLocales = readChunkLocales(
        value.locales,
        `${path}.locales`,
        knownLocales,
        headersPrefix,
        issues
      );
      const chunk: GTChunkEntry = { locales: chunkLocales };
      const hasDefault =
        defaultLocale !== undefined &&
        isRecord(value.locales) &&
        Object.hasOwn(value.locales, defaultLocale);

      if (liveSwitch) {
        if (defaultLocale !== undefined && !hasDefault) {
          issues.push({
            path: `${path}.locales`,
            message: `must include defaultLocale "${defaultLocale}" when liveSwitch is enabled`,
          });
        }
        if (
          typeof value.id !== 'string' ||
          !HASH_TOKEN_PATTERN.test(value.id)
        ) {
          issues.push({
            path: `${path}.id`,
            message: 'must be a valid layout id when liveSwitch is enabled',
          });
        }
        if (
          typeof value.slots !== 'number' ||
          !Number.isSafeInteger(value.slots) ||
          value.slots < 0
        ) {
          issues.push({
            path: `${path}.slots`,
            message:
              'must be a non-negative integer when liveSwitch is enabled',
          });
        }
        if (typeof value.id === 'string' && typeof value.slots === 'number') {
          const known = slotsById.get(value.id);
          if (known === undefined) {
            slotsById.set(value.id, value.slots);
          } else if (known !== value.slots) {
            issues.push({
              path: `${path}.id`,
              message: `is shared with a chunk that has ${known} slots, not ${value.slots}`,
            });
          }
          chunk.id = value.id;
          chunk.slots = value.slots;
        }
      } else if (hasDefault) {
        issues.push({
          path: `${path}.locales`,
          message: `must not include defaultLocale "${defaultLocale}" unless liveSwitch is enabled`,
        });
      }
      chunks[file] = chunk;
    }
  } else {
    issues.push({ path: 'chunks', message: 'must be an object' });
  }

  const passthroughChunks: string[] = [];
  if (input.passthroughChunks !== undefined) {
    if (Array.isArray(input.passthroughChunks)) {
      const seen = new Set<string>();
      input.passthroughChunks.forEach((value: unknown, index: number) => {
        const path = `passthroughChunks[${index}]`;
        const file = readPath(value, path, issues);
        if (file === undefined) return;
        if (
          (headersPrefix !== undefined && overlaps(file, headersPrefix)) ||
          (chunkPrefix !== undefined && overlaps(file, chunkPrefix))
        ) {
          issues.push({
            path,
            message: 'must not be under chunkPrefix or headersPrefix',
          });
          return;
        }
        if (Object.hasOwn(chunks, file)) {
          issues.push({ path, message: 'must not also be a key of chunks' });
          return;
        }
        if (seen.has(file)) {
          issues.push({ path, message: 'must not be listed twice' });
          return;
        }
        seen.add(file);
        passthroughChunks.push(file);
      });
      if (passthroughChunks.length > 0) {
        const hashes = new Map<string, Set<string>>();
        for (const chunk of Object.values(chunks)) {
          for (const [locale, entry] of Object.entries(chunk.locales)) {
            const set = hashes.get(locale) ?? new Set<string>();
            set.add(entry.hash);
            hashes.set(locale, set);
          }
        }
        for (const [locale, set] of hashes) {
          if (set.size > 1) {
            issues.push({
              path: 'passthroughChunks',
              message: `need one hash per locale, but the chunks of "${locale}" have ${set.size}`,
            });
          }
        }
      }
    } else {
      issues.push({ path: 'passthroughChunks', message: 'must be an array' });
    }
  }

  const documents: Record<string, string> = {};
  if (input.documents !== undefined) {
    if (isRecord(input.documents)) {
      for (const [locale, value] of Object.entries(input.documents)) {
        const path = `documents.${locale}`;
        if (!LOCALE_TOKEN_PATTERN.test(locale)) {
          issues.push({ path, message: 'key must be a valid locale token' });
          continue;
        }
        if (!knownLocales.has(locale)) {
          issues.push({
            path,
            message: 'key must be listed in locales or be defaultLocale',
          });
          continue;
        }
        const document = readPath(value, path, issues);
        if (document !== undefined) documents[locale] = document;
      }
    } else {
      issues.push({ path: 'documents', message: 'must be an object' });
    }
  }

  let buildId: string | null = null;
  if (input.buildId !== undefined && input.buildId !== null) {
    if (
      typeof input.buildId === 'string' &&
      input.buildId.length > 0 &&
      !hasControlCharacter(input.buildId)
    ) {
      buildId = input.buildId;
    } else {
      issues.push({
        path: 'buildId',
        message: 'must be a non-empty string or null',
      });
    }
  }

  if (
    issues.length > 0 ||
    defaultLocale === undefined ||
    chunkPrefix === undefined ||
    headersPrefix === undefined ||
    headerDeclaration === undefined ||
    headerLocation === undefined ||
    routing === undefined ||
    cookieName === undefined ||
    enableI18nCookieName === undefined ||
    localeHeader === undefined ||
    liveSwitch === undefined
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    manifest: {
      version: 1,
      defaultLocale,
      locales,
      chunkPrefix,
      headersPrefix,
      headerDeclaration,
      headerLocation,
      routing,
      cookieName,
      enableI18nCookieName,
      localeHeader,
      chunks,
      passthroughChunks,
      documents,
      liveSwitch,
      buildId,
    },
  };
}

function formatIssues(issues: readonly ManifestValidationIssue[]): string {
  return issues
    .map(
      (issue) => `${issue.path === '' ? '(root)' : issue.path} ${issue.message}`
    )
    .join('; ');
}

export class ManifestValidationError extends Error {
  readonly issues: readonly ManifestValidationIssue[];

  constructor(issues: readonly ManifestValidationIssue[]) {
    super(`Invalid gt-edge manifest: ${formatIssues(issues)}.`);
    this.name = 'ManifestValidationError';
    this.issues = issues;
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function defineManifest(input: GTSpliceManifestInput): GTSpliceManifest {
  const result = validateManifest(input);
  if (!result.ok) throw new ManifestValidationError(result.issues);
  return deepFreeze(result.manifest);
}

/** Where the manifest is under `headersPrefix`. */
export function manifestPathFor(
  headersPrefix: string = DEFAULT_HEADERS_PREFIX
): string {
  return `/${stripSlashes(headersPrefix)}/manifest.json`;
}

export function manifestFromStore(
  store: AssetStore,
  manifestPath: string = manifestPathFor()
): () => Promise<GTSpliceManifest> {
  let pending: Promise<GTSpliceManifest> | undefined;
  const load = async (): Promise<GTSpliceManifest> => {
    const text =
      store.getText !== undefined
        ? await store.getText(manifestPath)
        : await store.getHeader(manifestPath);
    if (text === null) {
      throw new Error(
        `The gt-edge manifest was not found at "${manifestPath}".`
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        `The gt-edge manifest at "${manifestPath}" is not valid JSON.`
      );
    }
    return defineManifest(parsed as GTSpliceManifestInput);
  };
  return () => {
    if (pending === undefined) {
      const attempt = Promise.resolve().then(load);
      pending = attempt;
      attempt.catch(() => {
        if (pending === attempt) pending = undefined;
      });
    }
    return pending;
  };
}

export type CachedManifestOptions = {
  /** Reload after this many milliseconds; omit to load once. */
  ttlMs?: number;
  now?: () => number;
  /** Receives refresh failures that are absorbed by serving the last good manifest. */
  onError?: (error: unknown) => void;
};

export function cachedManifest(
  loader: () => MaybePromise<GTSpliceManifest>,
  options: CachedManifestOptions = {}
): () => Promise<GTSpliceManifest> {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs;
  let current: { manifest: GTSpliceManifest; loadedAt: number } | undefined;
  let inflight: Promise<GTSpliceManifest> | undefined;

  const refresh = (): Promise<GTSpliceManifest> => {
    if (inflight !== undefined) return inflight;
    const attempt = Promise.resolve()
      .then(loader)
      .then(
        (manifest) => {
          current = { manifest, loadedAt: now() };
          return manifest;
        },
        (error: unknown) => {
          if (current === undefined) throw error;
          options.onError?.(error);
          current = { manifest: current.manifest, loadedAt: now() };
          return current.manifest;
        }
      )
      .finally(() => {
        inflight = undefined;
      });
    inflight = attempt;
    return attempt;
  };

  return () => {
    if (
      current !== undefined &&
      (ttlMs === undefined || now() - current.loadedAt < ttlMs)
    ) {
      return Promise.resolve(current.manifest);
    }
    return refresh();
  };
}
