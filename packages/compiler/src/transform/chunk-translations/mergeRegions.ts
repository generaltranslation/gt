import * as checked from './valueAt';

// Bound once: Vitest reads an import through its module object on every call, which made the region tests three times slower.
const { float64At, int32At, uint8At, valueAt } = checked;

/** What mergeRegions reads. The order of the regions decides ties. */
export type RegionMergeInput = {
  /**
   * The loads that pay for each region: `words` 32-bit words per region,
   * one bit per load
   */
  loads: Uint32Array;
  words: number;
  /**
   * The loads that hold each region by the time they run, in the shape of
   * `loads`. No load both pays for a region and holds it.
   */
  holders?: Uint32Array;
  /** The weight of each load */
  weights: Float64Array;
  /** The raw bytes of each region */
  bytes: Float64Array;
  /** Two regions merge only when they have the same class */
  classes: Int32Array;
  /** The block each region was in before, -1 for none, see mergeRegions */
  groups?: Int32Array;
  /** λ: what one more request costs a load, in bytes of `estimateSize` */
  requestCost: number;
  /** The size a file of so many raw bytes downloads as; never decreasing */
  estimateSize: (bytes: number) => number;
};

// Above every gain a block can have, also after rounding
const BOUND_SLACK = 1 + 1e-9;

/**
 * Merges regions into blocks, best pair first.
 *
 * A load downloads every block it pays for, whole. What the blocks cost is
 * the sum over blocks of `weight(loads) * (requestCost + estimateSize(bytes))`,
 * so merging two blocks gains
 *
 *   λ·p(S) + p(A)·ê(A) + p(B)·ê(B) − (p(A) + p(B) − p(S))·ê(A∪B)
 *
 * where S is the loads that pay for both, and so pay for one block less, and
 * the loads that pay for one and hold the other, which hold the merged block
 * and stop paying. The gain is only positive when there is such a load. The
 * pair with the largest gain merges, the first in region order on a tie,
 * until no pair gains.
 *
 * Each block keeps its best partner. A merged block is compared with the
 * others when it reaches the top, and a block whose partner merged away keeps
 * its old gain as an upper bound until it does, so the order is exactly best
 * pair first without a queue of all pairs.
 *
 * With `groups`, the regions of each group merge among themselves first and
 * every block after that. A group that came out of this function as one
 * block is put together again by the same merges, in the same order, so an
 * unchanged input gives its previous blocks back.
 *
 * Returns the block of each region, as the first region in it, and how many
 * pairs of blocks were compared.
 */
export function mergeRegions({
  loads,
  words,
  holders,
  weights,
  bytes,
  classes,
  groups,
  requestCost,
  estimateSize,
}: RegionMergeInput): { blocks: Int32Array; comparisons: number } {
  const count = bytes.length;
  // A row of payers for each block, then a row of holders for each
  const bits = new Uint32Array(2 * count * words);
  bits.set(loads);
  if (holders) bits.set(holders, count * words);
  const size = bytes.slice();
  const { intersect, index } = createIntersection(bits, words, weights);

  const weight = new Float64Array(count);
  const heldWeight = new Float64Array(count);
  const cost = new Float64Array(count);
  const bound = new Float64Array(count);
  const parent = new Int32Array(count);
  const partner = new Int32Array(count).fill(-1);
  // A block's partner is still its best while the partner's version is the same
  const partnerVersion = new Int32Array(count);
  const version = new Int32Array(count);
  const compared = new Uint8Array(count);
  const live = new Int32Array(count);
  const position = new Int32Array(count);
  let liveCount = count;
  let comparisons = 0;

  // A block gains at most what it costs its payers, and what its partner
  // costs its holders, which is no more than the largest block costs them
  let largest = 0;
  const getBound = (row: number) =>
    (float64At(weight, row) * (requestCost + float64At(cost, row)) +
      float64At(heldWeight, row) * (requestCost + largest)) *
    BOUND_SLACK;
  // The blocks each load pays for, and those it holds; a block that merged
  // away or stopped paying stays listed until the list is read
  const paying: number[][] = Array.from(weights, () => []);
  const holding: number[][] = Array.from(weights, () => []);
  const list = (lists: number[][], row: number, block: number) => {
    for (let word = 0; word < words; word++) {
      for (
        let rest = bits[row * words + word] ?? 0;
        rest !== 0;
        rest &= rest - 1
      ) {
        valueAt(lists, word * 32 + 31 - Math.clz32(rest & -rest)).push(block);
      }
    }
  };
  for (const [row, rowSize] of size.entries()) {
    index(row);
    index(count + row);
    list(paying, row, row);
    list(holding, count + row, row);
    weight[row] = intersect(row, row);
    heldWeight[row] = intersect(count + row, count + row);
    const rowCost = estimateSize(rowSize);
    cost[row] = rowCost;
    if (rowCost > largest) largest = rowCost;
    parent[row] = row;
    live[row] = row;
    position[row] = row;
  }

  /** Finds the best partner of a block among `candidates`. */
  const compare = (
    row: number,
    candidates: ArrayLike<number>,
    length: number
  ) => {
    const rowWeight = float64At(weight, row);
    const rowHeld = float64At(heldWeight, row);
    const rowCost = float64At(cost, row);
    const rowSize = float64At(size, row);
    const rowClass = int32At(classes, row);
    const paid = rowWeight * rowCost;
    let best = 0;
    let bestPartner = -1;
    const cannotWin = (gain: number, other: number) =>
      gain < best || (gain === best && (best === 0 || other > bestPartner));
    for (let at = 0; at < length; at++) {
      const other = candidates[at];
      if (other === undefined) {
        throw new RangeError(`No candidate at index ${at} of ${length}`);
      }
      if (other === row || parent[other] !== other) continue;
      if (classes[other] !== rowClass) continue;
      const otherWeight = float64At(weight, other);
      const otherHeld = float64At(heldWeight, other);
      const otherCost = float64At(cost, other);
      const total = paid + otherWeight * otherCost;
      const united = rowWeight + otherWeight;
      // The gain grows with the shared weight and shrinks with the merged
      // size, which is at least the larger of the two: both gains below are
      // upper bounds of the real one
      const least = rowCost > otherCost ? rowCost : otherCost;
      let shared =
        rowHeld === 0 && otherHeld === 0
          ? Math.min(rowWeight, otherWeight)
          : Math.min(rowWeight, otherWeight + otherHeld) +
            Math.min(otherWeight, rowHeld);
      let gain = total + requestCost * shared - (united - shared) * least;
      if (cannotWin(gain, other)) continue;
      comparisons++;
      // Added up in the order of the two blocks, whichever is compared
      const low = row < other ? row : other;
      const high = row < other ? other : row;
      shared = intersect(low, high);
      if (float64At(heldWeight, high) > 0) {
        shared += intersect(low, count + high);
      }
      if (float64At(heldWeight, low) > 0) {
        shared += intersect(high, count + low);
      }
      if (shared === 0) continue;
      gain = total + requestCost * shared - (united - shared) * least;
      if (cannotWin(gain, other)) continue;
      gain =
        total +
        requestCost * shared -
        (united - shared) * estimateSize(rowSize + float64At(size, other));
      if (
        gain > best ||
        (gain === best && bestPartner !== -1 && other < bestPartner)
      ) {
        best = gain;
        bestPartner = other;
      }
    }
    bound[row] = best;
    partner[row] = bestPartner;
    partnerVersion[row] =
      bestPartner === -1 ? 0 : int32At(version, bestPartner);
    compared[row] = 1;
  };

  const merge = (low: number, high: number) => {
    const payers = low * words;
    const held = (count + low) * words;
    for (let word = 0; word < words; word++) {
      const before = bits[payers + word] ?? 0;
      const heldBefore = bits[held + word] ?? 0;
      const holds = heldBefore | (bits[(count + high) * words + word] ?? 0);
      const pays = (before | (bits[high * words + word] ?? 0)) & ~holds;
      for (let rest = pays & ~before; rest !== 0; rest &= rest - 1) {
        valueAt(paying, word * 32 + 31 - Math.clz32(rest & -rest)).push(low);
      }
      for (let rest = holds & ~heldBefore; rest !== 0; rest &= rest - 1) {
        valueAt(holding, word * 32 + 31 - Math.clz32(rest & -rest)).push(low);
      }
      bits[payers + word] = pays;
      bits[held + word] = holds;
    }
    index(low);
    index(count + low);
    weight[low] = intersect(low, low);
    heldWeight[low] = intersect(count + low, count + low);
    const lowSize = float64At(size, low) + float64At(size, high);
    size[low] = lowSize;
    const lowCost = estimateSize(lowSize);
    cost[low] = lowCost;
    if (lowCost > largest) largest = lowCost;
    version[low] = int32At(version, low) + 1;
    compared[low] = 0;
    bound[low] = getBound(low);
    parent[high] = low;
    const last = int32At(live, --liveCount);
    const highPosition = int32At(position, high);
    live[highPosition] = last;
    position[last] = highPosition;
  };

  const sharing = new Int32Array(count);
  const seenFor = new Int32Array(count).fill(-1);
  let reads = 0;
  /**
   * Compares a block with those it shares a load with, which are the only
   * ones it can gain from: read from the loads' lists when that is fewer
   * blocks than all of them.
   */
  const compareWithSharing = (row: number) => {
    // The lists to read: for a load that pays for the block, the blocks it
    // pays for or holds; for one that holds it, the blocks it pays for
    const lists: number[][] = [];
    let listed = 0;
    for (const [from, kinds] of [
      [row, [paying, holding]],
      [count + row, [paying]],
    ] as const) {
      for (let word = 0; word < words && listed < liveCount; word++) {
        for (
          let rest = bits[from * words + word] ?? 0;
          rest !== 0;
          rest &= rest - 1
        ) {
          const load = word * 32 + 31 - Math.clz32(rest & -rest);
          for (const kind of kinds) {
            const blocks = valueAt(kind, load);
            lists.push(blocks);
            listed += blocks.length;
          }
        }
      }
    }
    if (listed >= liveCount) {
      compare(row, live, liveCount);
      return;
    }
    const read = reads++;
    let found = 0;
    for (const blocks of lists) {
      let kept = 0;
      for (const block of blocks) {
        if (parent[block] !== block) continue;
        blocks[kept++] = block;
        if (seenFor[block] === read) continue;
        seenFor[block] = read;
        sharing[found++] = block;
      }
      blocks.length = kept;
    }
    compare(row, sharing, found);
  };

  const run = (compareRow: (row: number) => void) => {
    for (let at = 0; at < liveCount; at++) {
      const row = int32At(live, at);
      compared[row] = 0;
      bound[row] = getBound(row);
    }
    for (;;) {
      let top = 0;
      let stale = -1;
      let low = -1;
      let high = -1;
      for (let at = 0; at < liveCount; at++) {
        const row = int32At(live, at);
        const value = float64At(bound, row);
        if (value <= 0 || value < top) continue;
        if (value > top) {
          top = value;
          stale = -1;
          low = -1;
        }
        const other = int32At(partner, row);
        if (
          !compared[row] ||
          parent[other] !== other ||
          version[other] !== partnerVersion[row]
        ) {
          if (stale === -1 || row < stale) stale = row;
          continue;
        }
        const first = row < other ? row : other;
        const second = row < other ? other : row;
        if (low === -1 || first < low || (first === low && second < high)) {
          low = first;
          high = second;
        }
      }
      if (stale !== -1) compareRow(stale);
      else if (low !== -1) merge(low, high);
      else return;
    }
  };

  if (groups) {
    const members = new Map<number, number[]>();
    for (const [row, rowGroup] of groups.entries()) {
      if (rowGroup === -1) continue;
      const group = members.get(rowGroup);
      if (group) group.push(row);
      else members.set(rowGroup, [row]);
    }
    const none: number[] = [];
    run((row) => {
      const group = members.get(int32At(groups, row)) ?? none;
      compare(row, group, group.length);
    });
  }
  run(compareWithSharing);

  const blocks = new Int32Array(count);
  for (const [row, rowParent] of parent.entries()) {
    // A block keeps the index of its first region, so parents come first
    blocks[row] = rowParent === row ? row : int32At(blocks, rowParent);
  }
  return { blocks, comparisons };
}

// A row with loads in at most this many words lists those words
const LISTED_WORDS = 4;

/**
 * The weight of the loads two rows share. With one weight for every load
 * that is a count of bits; otherwise the weights of each byte's bits are
 * summed once, in a table. Most rows have loads in a few words only, and say
 * which, so that only those are read: call `index` when a row changes.
 */
function createIntersection(
  bits: Uint32Array,
  words: number,
  weights: Float64Array
): {
  intersect: (first: number, second: number) => number;
  index: (row: number) => void;
} {
  const rows = bits.length / words;
  const listed = new Int32Array(rows * LISTED_WORDS);
  // LISTED_WORDS + 1 for a row with loads in more words than it lists
  const listedCount = new Uint8Array(rows);
  const index = (row: number) => {
    let count = 0;
    for (let word = 0; word < words && count <= LISTED_WORDS; word++) {
      if (bits[row * words + word] === 0) continue;
      if (count < LISTED_WORDS) listed[row * LISTED_WORDS + count] = word;
      count++;
    }
    listedCount[row] = count;
  };
  const unit = weights[0] ?? 1;
  const isUniform = weights.every((weight) => weight === unit);
  const counts = new Uint8Array(isUniform ? 1 << 16 : 0);
  for (let value = 1; value < counts.length; value++) {
    counts[value] = uint8At(counts, value >> 1) + (value & 1);
  }
  const sums = new Float64Array(isUniform ? 0 : words * 4 * 256);
  for (let offset = 0; offset < sums.length; offset += 256) {
    for (let value = 1; value < 256; value++) {
      const lowest = 31 - Math.clz32(value & -value);
      sums[offset + value] =
        (weights[(offset >> 8) * 8 + lowest] ?? 0) +
        float64At(sums, offset + (value & (value - 1)));
    }
  }
  /** The weight of the loads in one word of two rows. */
  const weigh = isUniform
    ? (both: number) =>
        (uint8At(counts, both & 0xffff) + uint8At(counts, both >>> 16)) * unit
    : (both: number, word: number) =>
        float64At(sums, word * 1024 + (both & 0xff)) +
        float64At(sums, word * 1024 + 256 + ((both >>> 8) & 0xff)) +
        float64At(sums, word * 1024 + 512 + ((both >>> 16) & 0xff)) +
        float64At(sums, word * 1024 + 768 + (both >>> 24));
  const intersect = (first: number, second: number) => {
    const firstOffset = first * words;
    const secondOffset = second * words;
    const firstCount = uint8At(listedCount, first);
    const secondCount = uint8At(listedCount, second);
    const sparse = firstCount <= secondCount ? first : second;
    const sparseCount = firstCount <= secondCount ? firstCount : secondCount;
    let sum = 0;
    if (sparseCount <= LISTED_WORDS) {
      const end = sparse * LISTED_WORDS + sparseCount;
      for (let at = sparse * LISTED_WORDS; at < end; at++) {
        const word = int32At(listed, at);
        const both =
          (bits[firstOffset + word] ?? 0) & (bits[secondOffset + word] ?? 0);
        if (both !== 0) sum += weigh(both, word);
      }
      return sum;
    }
    for (let word = 0; word < words; word++) {
      const both =
        (bits[firstOffset + word] ?? 0) & (bits[secondOffset + word] ?? 0);
      if (both !== 0) sum += weigh(both, word);
    }
    return sum;
  };
  return { intersect, index };
}
