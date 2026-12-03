import { Buffer } from 'node:buffer';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MAX_HEADER_BYTES } from '../constants.js';
import {
  findNewline,
  findNewlineSwar,
  GTSpliceError,
  HeaderCursor,
  normalizeHeaderReplacement,
  spliceChunkBytes,
  spliceChunkStream,
} from '../splice.js';
import type { GTSpliceErrorCode, SpliceOptions } from '../types.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const englishHeader = '["Hello","Wörld 🌍","中文"]';
const frenchHeader = '["Bonjour","Monde 🌍 é","中文 ✓"]';
const body =
  'globalThis.result = [__gt[0], __gt[1], __gt[2]];\n' +
  'globalThis.line = new Error("probe").stack;\n';
const englishSource = `const __gt=${englishHeader};\n${body}`;
const frenchSource = `const __gt=${frenchHeader};\n${body}`;
const englishBytes = encoder.encode(englishSource);

function splitEvery(bytes: Uint8Array, size: number): Uint8Array[] {
  const pieces: Uint8Array[] = [];
  for (let index = 0; index < bytes.length; index += size) {
    pieces.push(bytes.slice(index, index + size));
  }
  return pieces;
}

function splitAt(bytes: Uint8Array, ...points: number[]): Uint8Array[] {
  const pieces: Uint8Array[] = [];
  let start = 0;
  for (const point of [...points, bytes.length]) {
    pieces.push(bytes.slice(start, point));
    start = point;
  }
  return pieces;
}

function streamOf(pieces: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < pieces.length) controller.enqueue(pieces[index++]);
      else controller.close();
    },
  });
}

async function readPieces(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array[]> {
  const pieces: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return pieces;
    pieces.push(value);
  }
}

async function readText(stream: ReadableStream<Uint8Array>): Promise<string> {
  return decoder.decode(Buffer.concat(await readPieces(stream)));
}

async function spliceText(
  pieces: readonly Uint8Array[],
  headerJson: string,
  options?: SpliceOptions
): Promise<string> {
  const result = await spliceChunkStream(streamOf(pieces), headerJson, options);
  expect(result.spliced).toBe(true);
  return readText(result.stream);
}

function expectSpliceError(error: unknown, code: GTSpliceErrorCode) {
  expect(error).toBeInstanceOf(GTSpliceError);
  expect((error as GTSpliceError).code).toBe(code);
}

describe('findNewlineSwar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('matches Buffer#indexOf at every offset and newline position', () => {
    for (let length = 0; length <= 40; length++) {
      for (let position = -1; position < length; position++) {
        const bytes = new Uint8Array(length).fill(0x61);
        if (position >= 0) bytes[position] = 0x0a;
        if (position >= 0 && position + 5 < length) bytes[position + 5] = 0x0a;
        const reference = Buffer.from(bytes.buffer);
        for (let from = 0; from <= 16; from++) {
          expect(findNewlineSwar(bytes, from)).toBe(
            from >= length ? -1 : reference.indexOf(0x0a, from)
          );
        }
      }
    }
  });

  it('handles every byteOffset alignment of sliced views', () => {
    const backing = new Uint8Array(96).fill(0x7a);
    for (let byteOffset = 0; byteOffset < 16; byteOffset++) {
      for (let position = 0; position < 40; position++) {
        backing.fill(0x7a);
        backing[byteOffset + position] = 0x0a;
        const view = backing.subarray(byteOffset, byteOffset + 48);
        const reference = Buffer.from(
          view.buffer,
          view.byteOffset,
          view.byteLength
        );
        for (let from = 0; from <= 15; from++) {
          expect(findNewlineSwar(view, from)).toBe(
            reference.indexOf(0x0a, from)
          );
          expect(findNewline(view, from)).toBe(reference.indexOf(0x0a, from));
        }
      }
    }
  });

  it('ignores newlines in the backing buffer outside the view', () => {
    const backing = encoder.encode('\n\n\nabcdefgh\n\n');
    const view = backing.subarray(3, 11);
    expect(findNewlineSwar(view, 0)).toBe(-1);
    expect(findNewline(view, 0)).toBe(-1);
  });

  it('returns -1 when from is at or beyond the end without underflow', () => {
    const bytes = encoder.encode('abc\ndefgh\nijkl');
    expect(findNewlineSwar(bytes, bytes.length)).toBe(-1);
    expect(findNewlineSwar(bytes, bytes.length + 100)).toBe(-1);
    expect(findNewlineSwar(bytes, 8, 4)).toBe(-1);
    expect(findNewlineSwar(bytes, 4, 4)).toBe(-1);
    expect(findNewline(bytes, bytes.length + 3)).toBe(-1);
    expect(findNewline(bytes, 8, 4)).toBe(-1);
  });

  it('respects the end bound', () => {
    const bytes = encoder.encode('abcdefgh\nijklmnop\n');
    expect(findNewlineSwar(bytes, 0, 8)).toBe(-1);
    expect(findNewlineSwar(bytes, 0, 9)).toBe(8);
    expect(findNewline(bytes, 0, 8)).toBe(-1);
    expect(findNewline(bytes, 0, 9)).toBe(8);
    expect(findNewline(bytes, 9, 1000)).toBe(17);
    expect(findNewline(bytes, -5)).toBe(8);
  });

  it('falls back to SWAR when Buffer is unavailable', () => {
    vi.stubGlobal('Buffer', undefined);
    const bytes = encoder.encode('x'.repeat(37) + '\n' + 'y'.repeat(9));
    expect(findNewline(bytes, 0)).toBe(37);
    expect(findNewline(bytes.subarray(3), 0)).toBe(34);
    expect(findNewline(bytes, 38)).toBe(-1);
  });
});

describe('normalizeHeaderReplacement', () => {
  it('trims trailing whitespace and semicolons before checking lines', () => {
    expect(normalizeHeaderReplacement('["a"]\n')).toBe('["a"]');
    expect(normalizeHeaderReplacement('["a"];\n')).toBe('["a"]');
    expect(normalizeHeaderReplacement('["a"] ;\r\n\t ')).toBe('["a"]');
    expect(normalizeHeaderReplacement('  ["a"]')).toBe('  ["a"]');
  });

  it('escapes U+2028 and U+2029 so the header stays one line in every engine', () => {
    const normalized = normalizeHeaderReplacement('["a\u2028b\u2029c"]');
    expect(normalized).toBe('["a\\u2028b\\u2029c"]');
    expect(JSON.parse(normalized)).toEqual(['a\u2028b\u2029c']);
  });

  it('rejects empty and multiline replacements', () => {
    for (const value of ['', '\n', ';\n', ' ; \r\n']) {
      expect(() => normalizeHeaderReplacement(value)).toThrow(GTSpliceError);
    }
    for (const value of [
      '["a",\n"b"]',
      '["a"]\r["b"]',
      '["Bonjour"',
      '["Bonjour","Au rev',
      '{"0":"a"}',
      '"a"',
      '["a"]garbage',
    ]) {
      try {
        normalizeHeaderReplacement(value);
        expect.unreachable();
      } catch (error) {
        expectSpliceError(error, 'invalid-replacement');
      }
    }
  });
});

describe('HeaderCursor', () => {
  it('reports states while matching across one-byte pieces', () => {
    const cursor = new HeaderCursor();
    const states = splitEvery(englishBytes, 1).map(
      (piece) => cursor.push(piece).state
    );
    const declarationLength = 'const __gt='.length;
    expect(states.slice(0, declarationLength - 1)).toEqual(
      Array(declarationLength - 1).fill('matching-decl')
    );
    expect(states[declarationLength - 1]).toBe('scanning-line');
    const headerLength = encoder.encode(
      `const __gt=${englishHeader};\n`
    ).length;
    expect(states[headerLength - 1]).toBe('found');
    expect(cursor.byteLength).toBe(headerLength);
    expect(cursor.seen).toHaveLength(headerLength);
  });

  it('holds pieces by reference and slices without copying', () => {
    const cursor = new HeaderCursor();
    const pieces = splitAt(englishBytes, 4, 20);
    for (const piece of pieces) cursor.push(piece);
    expect(cursor.state).toBe('found');
    expect(cursor.seen[0]).toBe(pieces[0]);
    const slices = cursor.slice(2, 22);
    expect(slices.map((slice) => slice.buffer)).toEqual([
      pieces[0].buffer,
      pieces[1].buffer,
      pieces[2].buffer,
    ]);
    expect(decoder.decode(Buffer.concat(slices))).toBe(
      englishSource.slice(2, 22)
    );
  });

  it('ignores pushes after finishing', () => {
    const cursor = new HeaderCursor();
    const found = cursor.push(englishBytes);
    expect(found.state).toBe('found');
    expect(cursor.push(encoder.encode('more'))).toBe(found);
    expect(cursor.end()).toBe(found);
    expect(cursor.seen).toHaveLength(1);
  });

  it('rejects invalid options', () => {
    expect(() => new HeaderCursor({ headerDeclaration: '' })).toThrow(
      TypeError
    );
    expect(() => new HeaderCursor({ headerDeclaration: 'a\nb' })).toThrow(
      TypeError
    );
    expect(() => new HeaderCursor({ maxHeaderBytes: 0 })).toThrow(RangeError);
  });
});

describe('spliceChunkBytes', () => {
  it('replaces only the header value', () => {
    const result = spliceChunkBytes(englishBytes, frenchHeader);
    expect(result.spliced).toBe(true);
    expect(result.error).toBeUndefined();
    expect(decoder.decode(result.bytes)).toBe(frenchSource);
  });

  it('is byte-identical when splicing the original header back in', () => {
    const result = spliceChunkBytes(englishBytes, englishHeader);
    expect(Buffer.compare(result.bytes, englishBytes)).toBe(0);
  });

  it('trims a header file that ends with a newline', () => {
    const result = spliceChunkBytes(englishBytes, `${frenchHeader};\n`);
    expect(decoder.decode(result.bytes)).toBe(frenchSource);
  });

  it('keeps a CRLF line ending', () => {
    const source = englishSource.replace(';\n', ';\r\n');
    const result = spliceChunkBytes(encoder.encode(source), frenchHeader);
    expect(decoder.decode(result.bytes)).toBe(
      frenchSource.replace(';\n', ';\r\n')
    );
  });

  it('wraps the header with string or byte wrapper parts', () => {
    const fromStrings = spliceChunkBytes(englishBytes, frenchHeader, {
      wrapper: { prefix: '__gtM("abcdefgh","fr",', suffix: ')' },
    });
    expect(decoder.decode(fromStrings.bytes)).toBe(
      `const __gt=__gtM("abcdefgh","fr",${frenchHeader});\n${body}`
    );
    const fromBytes = spliceChunkBytes(englishBytes, frenchHeader, {
      wrapper: {
        prefix: encoder.encode('__gtM("abcdefgh","fr",'),
        suffix: encoder.encode(')'),
      },
    });
    expect(Buffer.compare(fromBytes.bytes, fromStrings.bytes)).toBe(0);
  });

  it('supports a custom declaration', () => {
    const source = `var T=${englishHeader};\n${body}`;
    const result = spliceChunkBytes(encoder.encode(source), frenchHeader, {
      headerDeclaration: 'var T=',
    });
    expect(decoder.decode(result.bytes)).toBe(
      `var T=${frenchHeader};\n${body}`
    );
  });

  describe('header location', () => {
    const preambles = [
      'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["a.js"])))=>i.map(i=>d[i]);\n',
      "'use client';\n",
      '\n',
      '// const __gt=["comment"] is not at the line start;\nlet x = 1; const __gt=[];\n',
    ];

    it.each(preambles)(
      'finds the header after a preamble in line-start mode: %j',
      async (preamble) => {
        const source = encoder.encode(preamble + englishSource);
        const result = spliceChunkBytes(source, frenchHeader, {
          headerLocation: 'line-start',
        });
        expect(decoder.decode(result.bytes)).toBe(preamble + frenchSource);
        expect(
          await spliceText(splitEvery(source, 1), frenchHeader, {
            headerLocation: 'line-start',
          })
        ).toBe(preamble + frenchSource);
      }
    );

    it('requires the header at byte 0 in first-line mode', () => {
      const source = encoder.encode(preambles[0] + englishSource);
      try {
        spliceChunkBytes(source, frenchHeader);
        expect.unreachable();
      } catch (error) {
        expectSpliceError(error, 'missing-header');
      }
    });

    it('matches only the first header line in line-start mode', () => {
      const source = encoder.encode(`${englishSource}const __gt=["x"];\n`);
      const result = spliceChunkBytes(source, frenchHeader, {
        headerLocation: 'line-start',
      });
      expect(decoder.decode(result.bytes)).toBe(
        `${frenchSource}const __gt=["x"];\n`
      );
    });
  });

  describe('errors', () => {
    const cases: Array<{
      name: string;
      source: string;
      code: GTSpliceErrorCode;
      options?: SpliceOptions;
      header?: string;
    }> = [
      { name: 'empty chunk', source: '', code: 'missing-header' },
      {
        name: 'missing declaration',
        source: 'console.log(1);\n',
        code: 'missing-header',
      },
      {
        name: 'partial declaration at EOF',
        source: 'const __g',
        code: 'missing-header',
      },
      {
        name: 'missing declaration in line-start mode',
        source: 'a\nb\nc\n',
        code: 'missing-header',
        options: { headerLocation: 'line-start' },
      },
      {
        name: 'header without newline',
        source: `const __gt=${englishHeader};`,
        code: 'unterminated-header',
      },
      {
        name: 'header without semicolon',
        source: `const __gt=${englishHeader}\nfoo();\n`,
        code: 'malformed-header',
      },
      {
        name: 'header with CR but no semicolon',
        source: `const __gt=${englishHeader}\r\nfoo();\n`,
        code: 'malformed-header',
      },
      {
        name: 'declaration followed directly by newline',
        source: 'const __gt=\n["a"];\n',
        code: 'malformed-header',
      },
      {
        name: 'header longer than maxHeaderBytes',
        source: englishSource,
        code: 'header-too-large',
        options: { maxHeaderBytes: 20 },
      },
      {
        name: 'maxHeaderBytes inside the declaration',
        source: englishSource,
        code: 'header-too-large',
        options: { maxHeaderBytes: 5 },
      },
      {
        name: 'no declaration within maxHeaderBytes in line-start mode',
        source: `${'x'.repeat(50)}\n${englishSource}`,
        code: 'missing-header',
        options: { headerLocation: 'line-start', maxHeaderBytes: 40 },
      },
      {
        name: 'empty replacement',
        source: englishSource,
        code: 'invalid-replacement',
        header: ';\n',
      },
      {
        name: 'multiline replacement',
        source: englishSource,
        code: 'invalid-replacement',
        header: '["a",\n"b"]',
      },
      {
        name: 'truncated JSON replacement',
        source: englishSource,
        code: 'invalid-replacement',
        header: '["Bonjour"',
      },
      {
        name: 'multiline wrapper',
        source: englishSource,
        code: 'invalid-replacement',
        options: { wrapper: { prefix: 'f(\n', suffix: ')' } },
      },
    ];

    it.each(cases)(
      'throws $code for $name',
      async ({ source, code, options, header }) => {
        const bytes = encoder.encode(source);
        try {
          spliceChunkBytes(bytes, header ?? frenchHeader, options);
          expect.unreachable();
        } catch (error) {
          expectSpliceError(error, code);
        }
        for (const size of [1, 3, 4096]) {
          await expect(
            spliceChunkStream(
              streamOf(splitEvery(bytes, size)),
              header ?? frenchHeader,
              options
            )
          ).rejects.toMatchObject({ code });
        }
      }
    );

    it.each(cases)(
      'falls back to the untouched chunk for $name',
      async ({ source, code, options, header }) => {
        const bytes = encoder.encode(source);
        const fallback = spliceChunkBytes(bytes, header ?? frenchHeader, {
          ...options,
          onError: 'fallback',
        });
        expect(fallback.spliced).toBe(false);
        expect(fallback.bytes).toBe(bytes);
        expectSpliceError(fallback.error, code);

        for (const size of [1, 2, 7, 4096]) {
          const result = await spliceChunkStream(
            streamOf(splitEvery(bytes, size)),
            header ?? frenchHeader,
            { ...options, onError: 'fallback' }
          );
          expect(result.spliced).toBe(false);
          expectSpliceError(result.error, code);
          expect(await readText(result.stream)).toBe(source);
        }
      }
    );
  });

  it('accepts a header exactly maxHeaderBytes long', () => {
    const headerLine = `const __gt=${englishHeader};\n`;
    const maxHeaderBytes = encoder.encode(headerLine).length;
    expect(
      spliceChunkBytes(englishBytes, frenchHeader, { maxHeaderBytes }).spliced
    ).toBe(true);
    expect(() =>
      spliceChunkBytes(englishBytes, frenchHeader, {
        maxHeaderBytes: maxHeaderBytes - 1,
      })
    ).toThrow(GTSpliceError);
  });

  it('defaults maxHeaderBytes to one mebibyte', () => {
    const big = `["${'a'.repeat(DEFAULT_MAX_HEADER_BYTES)}"]`;
    const source = encoder.encode(`const __gt=${big};\nx();\n`);
    expect(() => spliceChunkBytes(source, frenchHeader)).toThrow(
      expect.objectContaining({ code: 'header-too-large' })
    );
  });
});

describe('spliceChunkStream', () => {
  it('produces the same bytes for every piece size', async () => {
    for (const size of [1, 2, 3, 4, 5, 7, 11, 16, 64, 4096]) {
      expect(
        await spliceText(splitEvery(englishBytes, size), frenchHeader)
      ).toBe(frenchSource);
    }
  });

  it('produces the same bytes for every two- and three-way split', async () => {
    const headerEnd = encoder.encode(`const __gt=${englishHeader};\n`).length;
    for (let first = 1; first < englishBytes.length; first++) {
      expect(await spliceText(splitAt(englishBytes, first), frenchHeader)).toBe(
        frenchSource
      );
    }
    for (let first = 1; first < headerEnd + 2; first++) {
      for (let second = first + 1; second < headerEnd + 3; second++) {
        expect(
          await spliceText(splitAt(englishBytes, first, second), frenchHeader)
        ).toBe(frenchSource);
      }
    }
  });

  it('handles splits mid-declaration, between ; and newline and inside UTF-8', async () => {
    const semicolon = englishSource.indexOf(';\n');
    const semicolonByte = encoder.encode(
      englishSource.slice(0, semicolon)
    ).length;
    const emojiByte = encoder.encode(
      englishSource.slice(0, englishSource.indexOf('🌍'))
    ).length;
    const cjkByte = encoder.encode(
      englishSource.slice(0, englishSource.indexOf('中'))
    ).length;
    const splits = [
      [5],
      [6, 9],
      [semicolonByte + 1],
      [semicolonByte, semicolonByte + 1],
      [emojiByte + 1, emojiByte + 2, emojiByte + 3],
      [cjkByte + 1, cjkByte + 2],
    ];
    for (const points of splits) {
      expect(
        await spliceText(splitAt(englishBytes, ...points), frenchHeader)
      ).toBe(frenchSource);
    }
    const crlf = encoder.encode(englishSource.replace(';\n', ';\r\n'));
    for (const points of [[semicolonByte + 1], [semicolonByte + 2]]) {
      expect(await spliceText(splitAt(crlf, ...points), frenchHeader)).toBe(
        frenchSource.replace(';\n', ';\r\n')
      );
    }
  });

  it('skips empty pieces', async () => {
    const pieces = splitEvery(englishBytes, 5).flatMap((piece) => [
      new Uint8Array(0),
      piece,
    ]);
    expect(await spliceText(pieces, frenchHeader)).toBe(frenchSource);
  });

  it('emits wrapper and header bytes as separate pieces', async () => {
    const result = await spliceChunkStream(
      streamOf(splitEvery(englishBytes, 4096)),
      frenchHeader,
      { wrapper: { prefix: '__gtM("abcdefgh","fr",', suffix: ')' } }
    );
    const pieces = (await readPieces(result.stream)).map((piece) =>
      decoder.decode(piece)
    );
    expect(pieces).toEqual([
      'const __gt=',
      '__gtM("abcdefgh","fr",',
      frenchHeader,
      ')',
      `;\n${body}`,
    ]);
  });

  it('resolves before the rest of the body arrives', async () => {
    const headerLine = encoder.encode(`const __gt=${englishHeader};\nfoo`);
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const source = new ReadableStream<Uint8Array>({
      async pull(controller) {
        reads++;
        if (reads === 1) {
          controller.enqueue(headerLine);
          return;
        }
        await released;
        controller.enqueue(encoder.encode('();\n'));
        controller.close();
      },
    });
    const result = await spliceChunkStream(source, frenchHeader);
    expect(result.spliced).toBe(true);
    const text = readText(result.stream);
    release();
    expect(await text).toBe(`const __gt=${frenchHeader};\nfoo();\n`);
  });

  it('cancels the source when the output is cancelled', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(englishBytes);
      },
      cancel,
    });
    const result = await spliceChunkStream(source, frenchHeader);
    await result.stream.cancel('done');
    expect(cancel).toHaveBeenCalledWith('done');
  });

  it('cancels the source when it throws', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('nope\n'));
      },
      cancel,
    });
    await expect(spliceChunkStream(source, frenchHeader)).rejects.toMatchObject(
      {
        code: 'missing-header',
      }
    );
    expect(cancel).toHaveBeenCalled();
  });

  it('returns the untouched body when the replacement is invalid in fallback mode', async () => {
    const source = streamOf([englishBytes]);
    const result = await spliceChunkStream(source, '', { onError: 'fallback' });
    expect(result.spliced).toBe(false);
    expect(result.stream).toBe(source);
    expectSpliceError(result.error, 'invalid-replacement');
  });

  it('replays the seen pieces and the rest in fallback mode', async () => {
    const source = `const __gt=${englishHeader}\n${body}`;
    const pieces = splitEvery(encoder.encode(source), 3);
    const result = await spliceChunkStream(streamOf(pieces), frenchHeader, {
      onError: 'fallback',
    });
    expect(result.spliced).toBe(false);
    const output = await readPieces(result.stream);
    expect(output.length).toBe(pieces.length);
    output.forEach((piece, index) => expect(piece).toBe(pieces[index]));
  });

  it('propagates source errors', async () => {
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('disk on fire'));
      },
    });
    await expect(spliceChunkStream(source, frenchHeader)).rejects.toThrow(
      'disk on fire'
    );
  });
});

describe('spliced chunks run', () => {
  function run(source: string): {
    result: string[];
    line: string;
  } {
    const context = vm.createContext({
      __gtM: (_id: string, _locale: string, slots: string[]) => slots,
    });
    vm.runInContext(source, context, { filename: 'chunk.js' });
    return context as unknown as { result: string[]; line: string };
  }

  function probeLine(stack: string): string | undefined {
    return /chunk\.js:(\d+)/.exec(stack)?.[1];
  }

  it('executes translated strings at the original line numbers', async () => {
    const english = run(englishSource);
    expect(english.result).toEqual(['Hello', 'Wörld 🌍', '中文']);

    const spliced = await spliceText(splitEvery(englishBytes, 1), frenchHeader);
    const french = run(spliced);
    expect(french.result).toEqual(['Bonjour', 'Monde 🌍 é', '中文 ✓']);
    expect(probeLine(french.line)).toBe('3');
    expect(probeLine(french.line)).toBe(probeLine(english.line));
  });

  it('executes a live-switch wrapped header', () => {
    const { bytes } = spliceChunkBytes(englishBytes, frenchHeader, {
      wrapper: { prefix: '__gtM("abcdefgh","fr",', suffix: ')' },
    });
    expect(run(decoder.decode(bytes)).result).toEqual([
      'Bonjour',
      'Monde 🌍 é',
      '中文 ✓',
    ]);
  });
});
