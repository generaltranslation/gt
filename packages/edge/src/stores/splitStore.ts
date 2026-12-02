import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { stripSlashes } from '../core/slashes.js';
import type { AssetBody, AssetStore } from '../core/types.js';

export type SplitAssetStoreOptions = {
  /** Reads chunks and documents. */
  chunks: AssetStore;
  /** Reads `headersPrefix`'s contents, at paths without the prefix, such as `/manifest.json`. */
  headers: AssetStore;
  /** Defaults to `/_gt-headers`. */
  headersPrefix?: string;
};

function isUnder(assetPath: string, prefix: string): boolean {
  return assetPath === prefix || assetPath.startsWith(`${prefix}/`);
}

/**
 * One store over two: chunks from the client build, and the headers and
 * manifest from a directory the host does not serve, such as the server
 * build, because hosts serve the client build before the server runs.
 */
export function createSplitAssetStore({
  chunks,
  headers,
  headersPrefix = DEFAULT_HEADERS_PREFIX,
}: SplitAssetStoreOptions): AssetStore {
  const prefix = `/${stripSlashes(headersPrefix)}`;
  const inHeaders = (assetPath: string): string | null =>
    isUnder(assetPath, prefix) ? assetPath.slice(prefix.length) || '/' : null;
  const readAsset = (
    assetPath: string,
    read: (store: AssetStore, target: string) => Promise<AssetBody | null>
  ): Promise<AssetBody | null> => {
    const headerPath = inHeaders(assetPath);
    return headerPath === null
      ? read(chunks, assetPath)
      : read(headers, headerPath);
  };
  const store: AssetStore = {
    getChunk: (assetPath) =>
      readAsset(assetPath, (target, at) => target.getChunk(at)),
    getDocument: (assetPath) =>
      readAsset(assetPath, (target, at) => target.getDocument(at)),
    getHeader: async (assetPath) => {
      const headerPath = inHeaders(assetPath);
      return headerPath === null
        ? chunks.getHeader(assetPath)
        : headers.getHeader(headerPath);
    },
    getText: async (assetPath) => {
      const headerPath = inHeaders(assetPath);
      if (headerPath !== null) {
        return headers.getText
          ? headers.getText(headerPath)
          : headers.getHeader(headerPath);
      }
      return chunks.getText ? chunks.getText(assetPath) : null;
    },
  };
  if (chunks.getFallbackAsset) {
    const fallback = chunks.getFallbackAsset.bind(chunks);
    store.getFallbackAsset = (assetPath) => fallback(assetPath);
  }
  return store;
}
