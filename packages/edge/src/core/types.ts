export type MaybePromise<T> = T | Promise<T>;

export type GTRouting = 'cookie' | 'path' | 'header' | 'custom';
export type HeaderLocation = 'first-line' | 'line-start';

export type GTChunkLocaleEntry = {
  /**
   * Header hash or uniform per-locale build hash; because localized chunks are
   * served `immutable` with an ETag from this hash,
   * `<chunkPrefix>/<locale>/<hash><file>` must change whenever the source JS
   * or the translations change, through a content-addressed chunk filename or
   * a hash over the chunk body and header together.
   */
  hash: string;
  /** Store path inside `headersPrefix` (never directly served). */
  headerFile: string;
};

export type GTChunkEntry = {
  /** Live-switching only: 96-bit SHA-256 base64url slot-layout signature. */
  id?: string;
  /** Live-switching only: slot count verified at build time and before mutation. */
  slots?: number;
  locales: Record<string, GTChunkLocaleEntry>;
};

export type GTLiveSwitchConfig = {
  callee: string;
  slotsPrefix: string;
  switchPath: string;
  maxBatch: number;
  slotsCacheControl: string;
};

export type GTSpliceManifest = {
  version: 1;
  defaultLocale: string;
  locales: readonly string[];
  chunkPrefix: string;
  headersPrefix: string;
  headerDeclaration: string;
  headerLocation: HeaderLocation;
  routing: GTRouting;
  cookieName: string;
  /** Cookie whose value `false` makes documents serve `defaultLocale` privately, whatever the routing. */
  enableI18nCookieName: string | null;
  localeHeader: string;
  chunks: Record<string, GTChunkEntry>;
  /**
   * Default-locale chunks without a header, served unchanged under each
   * locale's hash, so a localized chunk's relative imports resolve. Needs one
   * hash per locale (`hashStrategy: 'locale'`).
   */
  passthroughChunks: readonly string[];
  documents: Record<string, string>;
  liveSwitch: GTLiveSwitchConfig | null;
  buildId: string | null;
};

type RequiredManifestInputKey =
  | 'version'
  | 'defaultLocale'
  | 'locales'
  | 'chunks';

export type GTSpliceManifestInput = Pick<
  GTSpliceManifest,
  RequiredManifestInputKey
> &
  Partial<
    Omit<GTSpliceManifest, RequiredManifestInputKey | 'liveSwitch'> & {
      liveSwitch: Partial<GTLiveSwitchConfig> | null;
    }
  >;

export type ManifestValidationIssue = {
  path: string;
  message: string;
};

export type ManifestValidationResult =
  | { ok: true; manifest: GTSpliceManifest }
  | { ok: false; issues: ManifestValidationIssue[] };

export type ManifestProvider =
  | GTSpliceManifest
  | (() => MaybePromise<GTSpliceManifest>);

export type GTSpliceErrorCode =
  | 'missing-header'
  | 'unterminated-header'
  | 'malformed-header'
  | 'header-too-large'
  | 'invalid-replacement';

export type SlotWrapperParts = {
  prefix: Uint8Array | string;
  suffix: Uint8Array | string;
};

export type SpliceOptions = {
  headerDeclaration?: string;
  headerLocation?: HeaderLocation;
  maxHeaderBytes?: number;
  onError?: 'throw' | 'fallback';
  /** Optional wrapper around the header JSON without concatenating large strings. */
  wrapper?: SlotWrapperParts;
};

export type SpliceBytesResult = {
  bytes: Uint8Array;
  spliced: boolean;
  error?: Error;
};

export type SpliceStreamResult = {
  stream: ReadableStream<Uint8Array>;
  spliced: boolean;
  error?: Error;
};

export type MatchChunkResult =
  | {
      kind: 'chunk';
      locale: string;
      hash: string;
      file: string;
      headerFile: string;
      chunk: GTChunkEntry;
      manifest: GTSpliceManifest;
      isPrevious: boolean;
    }
  | {
      kind: 'passthrough';
      locale: string;
      hash: string;
      file: string;
      manifest: GTSpliceManifest;
      isPrevious: boolean;
    }
  | {
      kind: 'sourcemap';
      locale: string;
      hash: string;
      englishMapPath: string;
    }
  | {
      kind: 'stale-hash';
      locale: string;
      requestedHash: string;
      currentHash: string;
      file: string;
      canonicalUrl: string;
    }
  | {
      kind: 'invalid';
      status: 400 | 404;
      reason: string;
    }
  | {
      kind: 'pass';
    };

export type MatchSlotsResult =
  | {
      kind: 'slot';
      locale: string;
      id: string;
      headerFile: string;
      slots: number;
      manifest: GTSpliceManifest;
      isPrevious: boolean;
    }
  | {
      kind: 'batch';
      locale: string;
      ids: string[];
      entries: Array<{
        id: string;
        headerFile: string;
        slots: number;
        isPrevious: boolean;
      }>;
      manifest: GTSpliceManifest;
    }
  | {
      kind: 'invalid';
      status: 400 | 404;
      reason: string;
      errorCode?: string;
    }
  | {
      kind: 'pass';
    };

export type AssetBody = {
  body: ReadableStream<Uint8Array>;
  contentType?: string;
  etag?: string;
  size?: number;
};

export type AssetStore = {
  getChunk(path: string): Promise<AssetBody | null>;
  getHeader(path: string): Promise<string | null>;
  getDocument(path: string): Promise<AssetBody | null>;
  getFallbackAsset?(path: string): Promise<AssetBody | null>;
  getText?(path: string): Promise<string | null>;
};

export type WaitUntilContext = {
  waitUntil?(promise: Promise<unknown>): void;
};

export type CacheStore = {
  match(key: string, request: Request): Promise<Response | undefined>;
  put(key: string, response: Response, ctx?: WaitUntilContext): Promise<void>;
};

export type LocaleResolution = {
  locale?: string;
  vary?: readonly string[];
};

export type LocaleResolver = (
  request: Request,
  manifest: GTSpliceManifest
) => string | undefined | LocaleResolution;

export type GTEdgeRequestEvent = {
  request: Request;
  rawTarget: string;
  url: URL;
  manifest: GTSpliceManifest;
};

export type GTEdgeChunkEvent = GTEdgeRequestEvent & {
  locale: string;
  hash: string;
  file: string;
  headerFile: string;
  cacheKey: string;
  isPrevious: boolean;
};

export type GTEdgeBeforeSpliceEvent = GTEdgeChunkEvent;

export type GTEdgeAfterSpliceEvent = GTEdgeChunkEvent & {
  durationMs: number;
  spliced: boolean;
  error?: unknown;
};

export type GTEdgeMissingAssetEvent = GTEdgeRequestEvent & {
  assetKind: 'chunk' | 'header' | 'document' | 'slot';
  path: string;
  locale?: string;
};

export type GTEdgeHeadersEvent = {
  request: Request;
  kind:
    | 'chunk'
    | 'passthrough'
    | 'document'
    | 'slot'
    | 'batch'
    | 'redirect'
    | 'fallback';
  locale?: string;
  file?: string;
  spliced?: boolean;
};

export type GTEdgeHooks = {
  onRequest?(event: GTEdgeRequestEvent): MaybePromise<Response | void>;
  onBeforeSplice?(event: GTEdgeBeforeSpliceEvent): MaybePromise<void>;
  onAfterSplice?(event: GTEdgeAfterSpliceEvent): MaybePromise<void>;
  onCacheHit?(event: GTEdgeChunkEvent): MaybePromise<void>;
  onCacheMiss?(event: GTEdgeChunkEvent): MaybePromise<void>;
  onMissingAsset?(
    event: GTEdgeMissingAssetEvent
  ): MaybePromise<Response | void>;
  rewriteHeaders?(headers: Headers, event: GTEdgeHeadersEvent): void;
  onError?(error: unknown, event: GTEdgeRequestEvent | undefined): void;
};

export type GTEdgePlugin = GTEdgeHooks & {
  name: string;
  wrapStore?(store: AssetStore): AssetStore;
  wrapCache?(cache: CacheStore): CacheStore;
};

export type GTEdgeHandlerOptions = {
  manifest?: ManifestProvider;
  manifestPath?: string;
  headersPrefix?: string;
  previousManifests?:
    | readonly GTSpliceManifest[]
    | (() => MaybePromise<readonly GTSpliceManifest[]>);
  store: AssetStore;
  cache?: CacheStore | false;
  /** Scopes chunk cache keys so handlers sharing a cache never serve each other's bytes; defaults to an id unique to this handler, so pass the same value to share entries across handlers or isolates. */
  cacheNamespace?: string;
  resolveLocale?: LocaleResolver;
  documents?: 'spa' | boolean;
  internalSecret?: string;
  internalHeader?: string;
  maxHeaderBytes?: number;
  hooks?: GTEdgeHooks;
  plugins?: readonly GTEdgePlugin[];
};

export type GTEdgeHandleContext = WaitUntilContext & {
  /** Optional raw request target (e.g. req.url from Node) before URL normalization. */
  rawTarget?: string;
};

export type GTEdgeHandler = {
  handle(request: Request, ctx?: GTEdgeHandleContext): Promise<Response | null>;
};
