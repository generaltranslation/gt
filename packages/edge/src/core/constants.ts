export const DEFAULT_CHUNK_PREFIX = '/_gt';
export const DEFAULT_HEADERS_PREFIX = '/_gt/headers';
export const DEFAULT_HEADER_DECLARATION = 'const __gt=';
export const DEFAULT_LIVE_SWITCH_CALLEE = '__gtM';
export const DEFAULT_SWITCH_PATH = '/_gt/switch';
export const DEFAULT_LIVE_SWITCH_MAX_BATCH = 64;
export const DEFAULT_LOCALE_HEADER = 'x-gt-locale';
export const DEFAULT_COOKIE_NAME = 'generaltranslation.locale';
export const DEFAULT_MAX_HEADER_BYTES = 1024 * 1024;

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const SWITCH_CACHE_CONTROL = 'public, no-cache';
export const STALE_REDIRECT_CACHE_CONTROL = 'public, max-age=60';
export const NO_STORE_CACHE_CONTROL = 'no-store';
export const PRIVATE_DOCUMENT_CACHE_CONTROL = 'private, no-store';
export const DOCUMENT_CACHE_CONTROL = 'private, no-cache';

export const LOCALE_TOKEN_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;
export const HASH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
