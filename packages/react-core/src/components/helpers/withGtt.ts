import type { GTMarker } from '../../utils/marker';

// A separate top-level assignment to _gtt keeps even unused components alive.
export function withGtt<
  F extends (...args: never[]) => unknown,
  G extends GTMarker,
>(fn: F, gtt: G): F & { _gtt: G } {
  return Object.assign(fn, { _gtt: gtt });
}
