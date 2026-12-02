export const DEFAULT_CHUNK_PREFIX = '/_gt';
export const DEFAULT_HEADERS_PREFIX = '/_gt-headers';
export const DEFAULT_HEADER_DECLARATION = 'const __gt=';
export const DEFAULT_COOKIE_NAME = 'gt_locale';
export const DEFAULT_LOCALE_HEADER = 'x-gt-locale';
export const DEFAULT_MAX_HEADER_BYTES = 1024 * 1024;
export const DEFAULT_MEMORY_CACHE_MAX_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MEMORY_CACHE_MAX_ENTRIES = 512;
export const DEFAULT_LIVE_SWITCH_CALLEE = '__gtM';
export const DEFAULT_LIVE_SWITCH_MAX_BATCH = 100;
export const DEFAULT_SLOTS_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=86400';
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const STALE_REDIRECT_CACHE_CONTROL = 'public, max-age=60';
export const NO_STORE_CACHE_CONTROL = 'no-store';
export const PRIVATE_DOCUMENT_CACHE_CONTROL = 'private, no-store';
export const INTERNAL_FETCH_HEADER = 'x-gt-edge-internal';
export const LOCALE_TOKEN_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;
export const HASH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
