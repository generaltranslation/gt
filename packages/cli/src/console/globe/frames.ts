import { inflateRawSync } from 'node:zlib';
import { GLOBE_FRAMES } from './frames.generated.js';

/** One frame: `rows * columns` brightness levels (0 empty, 1..255), row by row. */
export type GlobeFrame = Uint8Array;

export type GlobeFrameSet = {
  rows: number;
  columns: number;
  intro: GlobeFrame[];
  loop: GlobeFrame[];
  /** The resting logo; the intro and every loop end on it. */
  rest: GlobeFrame;
};

let decoded: GlobeFrameSet | undefined;

export function getGlobeFrames(): GlobeFrameSet {
  if (decoded) return decoded;
  const { rows, columns, introFrames, loopFrames, data } = GLOBE_FRAMES;
  const packed = inflateRawSync(Buffer.from(data, 'base64'));
  const size = rows * columns;
  const frameAt = (i: number): GlobeFrame =>
    packed.subarray(i * size, (i + 1) * size);
  const rest = frameAt(introFrames - 1);
  decoded = {
    rows,
    columns,
    intro: [
      ...Array.from({ length: introFrames - 1 }, (_, i) => frameAt(i)),
      rest,
    ],
    loop: Array.from({ length: loopFrames }, (_, i) =>
      frameAt(introFrames + i)
    ),
    rest,
  };
  return decoded;
}
