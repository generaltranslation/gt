import {
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_MAX_HEADER_BYTES,
} from './constants.js';
import type {
  GTSpliceErrorCode,
  HeaderLocation,
  SlotWrapperParts,
  SpliceBytesResult,
  SpliceOptions,
  SpliceStreamResult,
} from './types.js';

const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SEMICOLON = 0x3b;
const NEWLINE_WORD = 0x0a0a0a0a;
const LOW_BITS = 0x01010101;
const HIGH_BITS = 0x80808080;

const LINE_SEPARATORS = /[\u2028\u2029]/g;

const encoder = new TextEncoder();

function escapeLineSeparator(character: string): string {
  return character === '\u2028' ? '\\u2028' : '\\u2029';
}

type IndexableBuffer = {
  indexOf(value: number, byteOffset?: number): number;
};

type BufferFactory = {
  from(
    arrayBuffer: ArrayBufferLike,
    byteOffset?: number,
    length?: number
  ): IndexableBuffer;
};

export class GTSpliceError extends Error {
  readonly code: GTSpliceErrorCode;

  constructor(code: GTSpliceErrorCode, message: string) {
    super(message);
    this.name = 'GTSpliceError';
    this.code = code;
  }
}

export function findNewlineSwar(
  bytes: Uint8Array,
  from: number,
  end: number = bytes.length
): number {
  const limit = Math.min(end, bytes.length);
  let index = Math.max(0, from);
  if (index >= limit) return -1;

  while (index < limit && ((bytes.byteOffset + index) & 3) !== 0) {
    if (bytes[index] === NEWLINE) return index;
    index++;
  }

  if (index < limit) {
    const words = (limit - index) >>> 2;
    if (words > 0) {
      const view = new Uint32Array(
        bytes.buffer,
        bytes.byteOffset + index,
        words
      );
      for (let word = 0; word < words; word++) {
        const value = view[word] ^ NEWLINE_WORD;
        if (((value - LOW_BITS) & ~value & HIGH_BITS) !== 0) {
          const base = index + word * 4;
          for (let offset = 0; offset < 4; offset++) {
            if (bytes[base + offset] === NEWLINE) return base + offset;
          }
        }
      }
      index += words * 4;
    }
  }

  while (index < limit) {
    if (bytes[index] === NEWLINE) return index;
    index++;
  }
  return -1;
}

export function findNewline(
  bytes: Uint8Array,
  from: number,
  end: number = bytes.length
): number {
  const limit = Math.min(end, bytes.length);
  const start = Math.max(0, from);
  if (start >= limit) return -1;
  const factory = (globalThis as { Buffer?: BufferFactory }).Buffer;
  if (factory === undefined) return findNewlineSwar(bytes, start, limit);
  return factory
    .from(bytes.buffer, bytes.byteOffset, limit)
    .indexOf(NEWLINE, start);
}

export function normalizeHeaderReplacement(headerJson: string): string {
  let end = headerJson.length;
  while (end > 0) {
    const code = headerJson.charCodeAt(end - 1);
    if (
      code === 0x20 ||
      code === 0x09 ||
      code === CARRIAGE_RETURN ||
      code === NEWLINE ||
      code === SEMICOLON
    ) {
      end--;
    } else {
      break;
    }
  }
  const normalized = headerJson.slice(0, end);
  if (normalized.length === 0) {
    throw new GTSpliceError(
      'invalid-replacement',
      'The replacement header is empty.'
    );
  }
  if (normalized.includes('\n') || normalized.includes('\r')) {
    throw new GTSpliceError(
      'invalid-replacement',
      'The replacement header spans more than one line.'
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    throw new GTSpliceError(
      'invalid-replacement',
      'The replacement header is not valid JSON.'
    );
  }
  if (!Array.isArray(parsed)) {
    throw new GTSpliceError(
      'invalid-replacement',
      'The replacement header is not a JSON array.'
    );
  }
  return normalized.replace(LINE_SEPARATORS, escapeLineSeparator);
}

export type HeaderCursorState =
  | 'matching-decl'
  | 'scanning-line'
  | 'seeking-line-start'
  | 'found'
  | 'failed';

export type HeaderCursorStepResult =
  | { state: 'matching-decl' | 'scanning-line' | 'seeking-line-start' }
  | {
      state: 'found';
      /** Byte offset of the first byte after the declaration. */
      valueStart: number;
      /** Byte offset of the `;` that ends the header value. */
      valueEnd: number;
      /** Byte offset just past the header line's `\n`. */
      lineEnd: number;
    }
  | { state: 'failed'; error: GTSpliceError };

export type HeaderCursorOptions = Pick<
  SpliceOptions,
  'headerDeclaration' | 'headerLocation' | 'maxHeaderBytes'
>;

export class HeaderCursor {
  private readonly pieces: Uint8Array[] = [];
  private readonly declaration: Uint8Array;
  private readonly location: HeaderLocation;
  private readonly maxHeaderBytes: number;
  private current: HeaderCursorState = 'matching-decl';
  private result: HeaderCursorStepResult = { state: 'matching-decl' };
  private declarationIndex = 0;
  private totalBytes = 0;
  private valueStart = -1;
  private lastByte = -1;
  private secondLastByte = -1;

  constructor(options: HeaderCursorOptions = {}) {
    const declaration = options.headerDeclaration ?? DEFAULT_HEADER_DECLARATION;
    if (
      declaration.length === 0 ||
      declaration.includes('\n') ||
      declaration.includes('\r')
    ) {
      throw new TypeError(
        'headerDeclaration must be a non-empty, single-line string.'
      );
    }
    const location = options.headerLocation ?? 'first-line';
    if (location !== 'first-line' && location !== 'line-start') {
      throw new TypeError(
        "headerLocation must be 'first-line' or 'line-start'."
      );
    }
    const maxHeaderBytes = options.maxHeaderBytes ?? DEFAULT_MAX_HEADER_BYTES;
    if (!Number.isSafeInteger(maxHeaderBytes) || maxHeaderBytes <= 0) {
      throw new RangeError('maxHeaderBytes must be a positive integer.');
    }
    this.declaration = encoder.encode(declaration);
    this.location = location;
    this.maxHeaderBytes = maxHeaderBytes;
  }

  get state(): HeaderCursorState {
    return this.current;
  }

  /** Pieces pushed so far, held by reference. */
  get seen(): readonly Uint8Array[] {
    return this.pieces;
  }

  get byteLength(): number {
    return this.totalBytes;
  }

  push(piece: Uint8Array): HeaderCursorStepResult {
    if (this.current === 'found' || this.current === 'failed') {
      return this.result;
    }
    if (piece.byteLength === 0) return this.result;

    const pieceStart = this.totalBytes;
    this.pieces.push(piece);
    this.totalBytes += piece.byteLength;
    const limit = Math.min(piece.byteLength, this.maxHeaderBytes - pieceStart);

    let index = 0;
    while (index < limit) {
      if (this.current === 'matching-decl') {
        if (piece[index] === this.declaration[this.declarationIndex]) {
          this.declarationIndex++;
          index++;
          if (this.declarationIndex === this.declaration.length) {
            this.current = 'scanning-line';
            this.valueStart = pieceStart + index;
          }
        } else if (this.location === 'first-line') {
          return this.fail(
            'missing-header',
            'The chunk does not start with the header declaration.'
          );
        } else {
          this.current = 'seeking-line-start';
          this.declarationIndex = 0;
        }
      } else if (this.current === 'seeking-line-start') {
        const newline = findNewline(piece, index, limit);
        if (newline === -1) {
          index = limit;
        } else {
          index = newline + 1;
          this.current = 'matching-decl';
        }
      } else {
        const newline = findNewline(piece, index, limit);
        if (newline === -1) {
          index = limit;
        } else {
          return this.complete(piece, pieceStart, newline);
        }
      }
    }

    if (limit < piece.byteLength) {
      if (
        this.current === 'scanning-line' ||
        (this.current === 'matching-decl' && this.declarationIndex > 0)
      ) {
        return this.fail(
          'header-too-large',
          `The header line does not end within ${this.maxHeaderBytes} bytes.`
        );
      }
      return this.fail(
        'missing-header',
        `No header declaration starts within the first ${this.maxHeaderBytes} bytes.`
      );
    }

    if (piece.byteLength >= 2) {
      this.secondLastByte = piece[piece.byteLength - 2];
      this.lastByte = piece[piece.byteLength - 1];
    } else {
      this.secondLastByte = this.lastByte;
      this.lastByte = piece[0];
    }
    this.result = { state: this.current };
    return this.result;
  }

  end(): HeaderCursorStepResult {
    if (this.current === 'found' || this.current === 'failed') {
      return this.result;
    }
    if (this.current === 'scanning-line') {
      return this.fail(
        'unterminated-header',
        'The chunk ended before the header line ended.'
      );
    }
    return this.fail(
      'missing-header',
      'The chunk ended before a header declaration was found.'
    );
  }

  /** Subarrays of the seen pieces covering the byte range `[start, end)`. */
  slice(start: number, end: number = this.totalBytes): Uint8Array[] {
    const parts: Uint8Array[] = [];
    let pieceStart = 0;
    for (const piece of this.pieces) {
      const pieceEnd = pieceStart + piece.byteLength;
      if (pieceEnd > start && pieceStart < end) {
        const from = Math.max(start, pieceStart) - pieceStart;
        const to = Math.min(end, pieceEnd) - pieceStart;
        parts.push(
          from === 0 && to === piece.byteLength
            ? piece
            : piece.subarray(from, to)
        );
      }
      if (pieceEnd >= end) break;
      pieceStart = pieceEnd;
    }
    return parts;
  }

  private byteAt(piece: Uint8Array, pieceStart: number, position: number) {
    if (position >= pieceStart) return piece[position - pieceStart];
    if (position === pieceStart - 1) return this.lastByte;
    if (position === pieceStart - 2) return this.secondLastByte;
    return -1;
  }

  private complete(
    piece: Uint8Array,
    pieceStart: number,
    newlineIndex: number
  ): HeaderCursorStepResult {
    const newlinePosition = pieceStart + newlineIndex;
    let semicolonPosition = newlinePosition - 1;
    if (
      semicolonPosition >= this.valueStart &&
      this.byteAt(piece, pieceStart, semicolonPosition) === CARRIAGE_RETURN
    ) {
      semicolonPosition--;
    }
    if (
      semicolonPosition < this.valueStart ||
      this.byteAt(piece, pieceStart, semicolonPosition) !== SEMICOLON
    ) {
      return this.fail(
        'malformed-header',
        'The header line does not end with `;` before its line break.'
      );
    }
    this.current = 'found';
    this.result = {
      state: 'found',
      valueStart: this.valueStart,
      valueEnd: semicolonPosition,
      lineEnd: newlinePosition + 1,
    };
    return this.result;
  }

  private fail(
    code: GTSpliceErrorCode,
    message: string
  ): HeaderCursorStepResult {
    this.current = 'failed';
    this.result = { state: 'failed', error: new GTSpliceError(code, message) };
    return this.result;
  }
}

function wrapperBytes(part: Uint8Array | string): Uint8Array {
  const bytes = typeof part === 'string' ? encoder.encode(part) : part;
  if (bytes.includes(NEWLINE) || bytes.includes(CARRIAGE_RETURN)) {
    throw new GTSpliceError(
      'invalid-replacement',
      'The header wrapper spans more than one line.'
    );
  }
  return bytes;
}

function replacementParts(
  headerJson: string,
  wrapper: SlotWrapperParts | undefined
): Uint8Array[] {
  const header = encoder.encode(normalizeHeaderReplacement(headerJson));
  if (wrapper === undefined) return [header];
  const parts = [
    wrapperBytes(wrapper.prefix),
    header,
    wrapperBytes(wrapper.suffix),
  ];
  return parts.filter((part) => part.byteLength > 0);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.byteLength;
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export function spliceChunkBytes(
  bytes: Uint8Array,
  headerJson: string,
  options: SpliceOptions = {}
): SpliceBytesResult {
  const onError = options.onError ?? 'throw';
  const cursor = new HeaderCursor(options);

  let parts: Uint8Array[];
  try {
    parts = replacementParts(headerJson, options.wrapper);
  } catch (error) {
    if (onError === 'throw' || !(error instanceof GTSpliceError)) throw error;
    return { bytes, spliced: false, error };
  }

  let step = cursor.push(bytes);
  if (step.state !== 'found' && step.state !== 'failed') step = cursor.end();
  if (step.state === 'failed') {
    if (onError === 'throw') throw step.error;
    return { bytes, spliced: false, error: step.error };
  }
  if (step.state !== 'found') throw new Error('unreachable');

  return {
    bytes: concatBytes([
      bytes.subarray(0, step.valueStart),
      ...parts,
      bytes.subarray(step.valueEnd),
    ]),
    spliced: true,
  };
}

function replayStream(
  initial: readonly Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array> | undefined
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (index < initial.length) {
        const piece = initial[index++];
        if (piece.byteLength > 0) {
          controller.enqueue(piece);
          return;
        }
      }
      if (reader === undefined) {
        controller.close();
        return;
      }
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        if (value.byteLength > 0) {
          controller.enqueue(value);
          return;
        }
      }
    },
    cancel(reason) {
      return reader?.cancel(reason);
    },
  });
}

/**
 * Resolves once the header line is spliced, or the fallback is chosen, so the
 * caller knows `spliced` before it sends response headers.
 */
export async function spliceChunkStream(
  body: ReadableStream<Uint8Array>,
  headerJson: string,
  options: SpliceOptions = {}
): Promise<SpliceStreamResult> {
  const onError = options.onError ?? 'throw';
  const cursor = new HeaderCursor(options);

  let parts: Uint8Array[];
  try {
    parts = replacementParts(headerJson, options.wrapper);
  } catch (error) {
    if (onError === 'throw' || !(error instanceof GTSpliceError)) {
      await body.cancel(error).catch(() => undefined);
      throw error;
    }
    return { stream: body, spliced: false, error };
  }

  const reader = body.getReader();
  let step: HeaderCursorStepResult = { state: 'matching-decl' };
  let finished = false;
  try {
    while (step.state !== 'found' && step.state !== 'failed') {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        step = cursor.end();
      } else {
        step = cursor.push(value);
      }
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  }

  if (step.state === 'failed') {
    if (onError === 'throw') {
      if (!finished) await reader.cancel(step.error).catch(() => undefined);
      throw step.error;
    }
    return {
      stream: replayStream(cursor.seen, finished ? undefined : reader),
      spliced: false,
      error: step.error,
    };
  }
  if (step.state !== 'found') throw new Error('unreachable');

  return {
    stream: replayStream(
      [
        ...cursor.slice(0, step.valueStart),
        ...parts,
        ...cursor.slice(step.valueEnd),
      ],
      reader
    ),
    spliced: true,
  };
}
