import {
  DEFAULT_CHUNK_PREFIX,
  HASH_TOKEN_PATTERN,
  LOCALE_TOKEN_PATTERN,
} from '../core/constants.js';
import { stripTrailingSlashes } from '../core/slashes.js';

export type SourcemapNormalizeOptions = {
  chunkPrefix?: string;
};

export type SentryStackFrame = {
  filename?: string;
  abs_path?: string;
};

type SentryStacktraceLike = {
  frames?: SentryStackFrame[];
};

type SentryStacktraceContainerLike = {
  stacktrace?: SentryStacktraceLike;
};

export type SentryEventLike = {
  exception?: { values?: SentryStacktraceContainerLike[] };
  threads?: { values?: SentryStacktraceContainerLike[] };
};

export type DatadogEventLike = {
  error?: {
    stack?: string;
    resource?: { url?: string };
  };
};

const patternCache = new Map<string, RegExp>();

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function innerSource(pattern: RegExp): string {
  return pattern.source.replace(/^\^/, '').replace(/\$$/, '');
}

function localizedSegmentPattern(chunkPrefix: string): RegExp {
  const cached = patternCache.get(chunkPrefix);
  if (cached) return cached;
  const prefix = escapeRegExp(stripTrailingSlashes(chunkPrefix));
  const pattern = new RegExp(
    `(^|[\\s(@"'\`=]|(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]*:\\/\\/[^/\\s()"'\`]*)` +
      `${prefix}\\/${innerSource(LOCALE_TOKEN_PATTERN)}\\/${innerSource(HASH_TOKEN_PATTERN)}(?=\\/)`,
    'g'
  );
  patternCache.set(chunkPrefix, pattern);
  return pattern;
}

function normalize(text: string, options: SourcemapNormalizeOptions): string {
  const pattern = localizedSegmentPattern(
    options.chunkPrefix ?? DEFAULT_CHUNK_PREFIX
  );
  pattern.lastIndex = 0;
  return text.replace(pattern, '$1');
}

export function toEnglishChunkUrl(
  url: string,
  options: SourcemapNormalizeOptions = {}
): string {
  return normalize(url, options);
}

export function normalizeStackTrace(
  stack: string,
  options: SourcemapNormalizeOptions = {}
): string {
  return normalize(stack, options);
}

export function sentryFrameIteratee(
  options: SourcemapNormalizeOptions = {}
): <F extends SentryStackFrame>(frame: F) => F {
  return <F extends SentryStackFrame>(frame: F): F => {
    const filename =
      frame.filename === undefined
        ? undefined
        : normalize(frame.filename, options);
    const absPath =
      frame.abs_path === undefined
        ? undefined
        : normalize(frame.abs_path, options);
    if (filename === frame.filename && absPath === frame.abs_path) {
      return frame;
    }
    const next: F = { ...frame };
    if (filename !== undefined) next.filename = filename;
    if (absPath !== undefined) next.abs_path = absPath;
    return next;
  };
}

function normalizeContainers<C extends SentryStacktraceContainerLike>(
  values: C[],
  iteratee: <F extends SentryStackFrame>(frame: F) => F
): C[] {
  let changed = false;
  const nextValues = values.map((value) => {
    const frames = value.stacktrace?.frames;
    if (!frames) return value;
    let framesChanged = false;
    const nextFrames = frames.map((frame) => {
      const nextFrame = iteratee(frame);
      if (nextFrame !== frame) framesChanged = true;
      return nextFrame;
    });
    if (!framesChanged) return value;
    changed = true;
    return {
      ...value,
      stacktrace: { ...value.stacktrace, frames: nextFrames },
    };
  });
  return changed ? nextValues : values;
}

export function createSentryBeforeSend(
  options: SourcemapNormalizeOptions = {}
): <T extends SentryEventLike>(event: T) => T {
  const iteratee = sentryFrameIteratee(options);
  return <T extends SentryEventLike>(event: T): T => {
    let next = event;
    const exceptionValues = event.exception?.values;
    if (exceptionValues) {
      const values = normalizeContainers(exceptionValues, iteratee);
      if (values !== exceptionValues) {
        next = { ...next, exception: { ...event.exception, values } };
      }
    }
    const threadValues = event.threads?.values;
    if (threadValues) {
      const values = normalizeContainers(threadValues, iteratee);
      if (values !== threadValues) {
        next = { ...next, threads: { ...event.threads, values } };
      }
    }
    return next;
  };
}

/**
 * Datadog RUM `beforeSend`: rewrites `error.stack` and `error.resource.url` in
 * place, as Datadog only keeps in-place edits, and returns `true` to send the event.
 */
export function createDatadogBeforeSend(
  options: SourcemapNormalizeOptions = {}
): (event: unknown) => boolean {
  return (event) => {
    if (typeof event !== 'object' || event === null || !('error' in event)) {
      return true;
    }
    const error = event.error;
    if (typeof error !== 'object' || error === null) return true;
    if ('stack' in error && typeof error.stack === 'string') {
      error.stack = normalize(error.stack, options);
    }
    const resource = 'resource' in error ? error.resource : undefined;
    if (
      typeof resource === 'object' &&
      resource !== null &&
      'url' in resource &&
      typeof resource.url === 'string'
    ) {
      resource.url = normalize(resource.url, options);
    }
    return true;
  };
}
