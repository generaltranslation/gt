export type GTChunkLocaleEntry = { hash: string; headerFile: string };
export type GTChunkEntry = {
  id: string;
  slots: number;
  locales: Record<string, GTChunkLocaleEntry>;
};
export type GTLiveSwitchConfig = {
  callee: string;
  switchPath: string;
  maxBatch: number;
};
export type GTSpliceManifest = {
  version: 1;
  defaultLocale: string;
  locales: readonly string[];
  chunkPrefix: string;
  headersPrefix: string;
  headerDeclaration: string;
  cookieName: string;
  enableI18nCookieName: string | null;
  liveSwitch: GTLiveSwitchConfig;
  documents: Record<string, string>;
  chunks: Record<string, GTChunkEntry>;
  publicAssets: readonly string[];
};
export type GTSpliceManifestInput = Pick<
  GTSpliceManifest,
  'defaultLocale' | 'locales' | 'chunks'
> &
  Partial<
    Omit<
      GTSpliceManifest,
      'defaultLocale' | 'locales' | 'chunks' | 'liveSwitch'
    >
  > & {
    liveSwitch?: Partial<GTLiveSwitchConfig>;
  };
export type LocaleResolution = { locale?: string; vary?: readonly string[] };
export type LocaleResolver = (
  request: Request,
  manifest: GTSpliceManifest
) => string | undefined | LocaleResolution;
export type AssetBody = {
  body: Uint8Array | ReadableStream<Uint8Array> | string;
  contentType?: string;
  etag?: string;
};
export type AssetStore = {
  get(path: string, request?: Request): Promise<AssetBody | null>;
};
export type CacheStore = {
  get(key: string): Promise<Response | null>;
  put(key: string, response: Response): Promise<void>;
};
export type GTEdgeExecutionContext = {
  waitUntil?(promise: Promise<unknown>): void;
  rawPathname?: string;
};
export type GTEdgeHandler = {
  handle(
    request: Request,
    ctx?: GTEdgeExecutionContext
  ): Promise<Response | null>;
};
export type GTEdgeHandlerOptions = {
  manifest: GTSpliceManifest | (() => Promise<GTSpliceManifest>);
  store: AssetStore;
  cache?: CacheStore;
  resolveLocale?: LocaleResolver;
  maxHeaderBytes?: number;
  cacheNamespace?: string;
};
export type GTSpliceErrorCode =
  | 'missing-header'
  | 'malformed-header'
  | 'header-too-large'
  | 'invalid-replacement'
  | 'slot-count-mismatch';
export type SpliceOptions = {
  declaration?: string;
  callee?: string;
  expectedSlots?: number;
  maxHeaderBytes?: number;
};
export type ChunkRouteMatch =
  | { kind: 'pass' }
  | { kind: 'invalid'; status: 400 | 404; reason: string }
  | {
      kind: 'chunk';
      locale: string;
      hash: string;
      file: string;
      urlFile: string;
      chunk: GTChunkEntry;
      entry: GTChunkLocaleEntry;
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
      kind: 'asset';
      locale: string;
      hash: string;
      file: string;
      urlFile: string;
    };
export type SwitchRouteMatch =
  | { kind: 'pass' }
  | { kind: 'invalid'; status: 400 | 404; reason: string }
  | {
      kind: 'switch';
      locale: string;
      chunks: ReadonlyArray<{ file: string; chunk: GTChunkEntry }>;
    };
