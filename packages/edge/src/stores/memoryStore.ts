import type { AssetBody, AssetStore } from '../core/types.js';

export type MemoryAssetStoreInput = {
  chunks?: Record<string, string | Uint8Array>;
  headers?: Record<string, string>;
  documents?: Record<string, string | Uint8Array>;
  fallbackAssets?: Record<string, string | Uint8Array>;
  text?: Record<string, string>;
};

export type MemoryAssetStoreOptions = {
  /** Splits every served body into pieces of this many bytes; omit to serve one piece. */
  streamChunkSize?: number;
};

const JS_CONTENT_TYPE = 'application/javascript; charset=utf-8';
const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';

const encoder = new TextEncoder();

function toBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === 'string' ? encoder.encode(value) : value;
}

function toBytesRecord(
  record: Record<string, string | Uint8Array> | undefined
): Map<string, Uint8Array> {
  const map = new Map<string, Uint8Array>();
  if (!record) return map;
  for (const [key, value] of Object.entries(record)) {
    map.set(key, toBytes(value));
  }
  return map;
}

function toStringRecord(
  record: Record<string, string> | undefined
): Map<string, string> {
  return new Map(record ? Object.entries(record) : []);
}

function streamBytes(
  bytes: Uint8Array,
  pieceSize: number | undefined
): ReadableStream<Uint8Array> {
  const size =
    pieceSize !== undefined && pieceSize > 0
      ? Math.floor(pieceSize)
      : bytes.byteLength;
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(offset + Math.max(size, 1), bytes.byteLength);
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
      if (offset >= bytes.byteLength) controller.close();
    },
  });
}

export class MemoryAssetStore implements AssetStore {
  readonly #chunks: Map<string, Uint8Array>;
  readonly #headers: Map<string, string>;
  readonly #documents: Map<string, Uint8Array>;
  readonly #fallbackAssets: Map<string, Uint8Array>;
  readonly #text: Map<string, string>;
  readonly #streamChunkSize: number | undefined;

  constructor(
    input: MemoryAssetStoreInput = {},
    options: MemoryAssetStoreOptions = {}
  ) {
    this.#chunks = toBytesRecord(input.chunks);
    this.#headers = toStringRecord(input.headers);
    this.#documents = toBytesRecord(input.documents);
    this.#fallbackAssets = toBytesRecord(input.fallbackAssets);
    this.#text = toStringRecord(input.text);
    this.#streamChunkSize = options.streamChunkSize;
  }

  async getChunk(path: string): Promise<AssetBody | null> {
    return this.#body(this.#chunks.get(path), JS_CONTENT_TYPE);
  }

  async getHeader(path: string): Promise<string | null> {
    return this.#headers.get(path) ?? null;
  }

  async getDocument(path: string): Promise<AssetBody | null> {
    return this.#body(this.#documents.get(path), HTML_CONTENT_TYPE);
  }

  async getFallbackAsset(path: string): Promise<AssetBody | null> {
    return this.#body(this.#fallbackAssets.get(path), undefined);
  }

  async getText(path: string): Promise<string | null> {
    return this.#text.get(path) ?? this.#headers.get(path) ?? null;
  }

  #body(
    bytes: Uint8Array | undefined,
    contentType: string | undefined
  ): AssetBody | null {
    if (!bytes) return null;
    const body: AssetBody = {
      body: streamBytes(bytes, this.#streamChunkSize),
      size: bytes.byteLength,
    };
    if (contentType) body.contentType = contentType;
    return body;
  }
}
