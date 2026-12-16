import { decode, encode } from '@jridgewell/sourcemap-codec';
import { describe, expect, it } from 'vitest';
import { moveMappings } from '../chunkSourceMap';

describe('moveMappings', () => {
  it('leaves out the segments of a map line past the end of the code', () => {
    const mappings = encode([[[0, 0, 0, 0]], [[0, 0, 1, 0]]]);

    expect(decode(moveMappings(mappings, 'a', []))).toEqual([[[0, 0, 0, 0]]]);
  });
});
