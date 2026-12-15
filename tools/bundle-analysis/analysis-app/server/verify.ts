import assert from 'node:assert/strict';
import { join } from 'node:path';
import { compare } from '../shared/comparison.ts';
import { readSnapshot } from './snapshot.ts';

const dir = process.argv[2];
assert(dir, 'Pass the snapshot directory');
const base = readSnapshot(join(dir, 'base.json'));
const head = readSnapshot(join(dir, 'head.json'));
assert(
  compare(base, head).some((row) => row.kind === 'client'),
  'No browser comparison'
);
process.stdout.write(JSON.stringify({ base, head }));
