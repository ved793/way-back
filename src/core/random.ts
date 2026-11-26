/**
 * Tiny deterministic PRNG (mulberry32). The daily board must be identical for
 * everybody, everywhere, forever, so nothing in the game may use Math.random.
 */

export type Rng = () => number;

export function hashString(input: string): number {
  // FNV-1a, 32-bit.
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates over a copy; the input array is never mutated. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(rng() * (index + 1));
    const temp = result[index] as T;
    result[index] = result[swapWith] as T;
    result[swapWith] = temp;
  }
  return result;
}

export function randomInt(rng: Rng, minInclusive: number, maxInclusive: number): number {
  if (!Number.isInteger(minInclusive) || !Number.isInteger(maxInclusive)) {
    throw new TypeError('randomInt bounds must be integers');
  }
  if (maxInclusive < minInclusive) {
    throw new RangeError('randomInt upper bound must not be below the lower bound');
  }
  return minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1));
}
