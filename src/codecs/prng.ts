import { createHash } from "node:crypto";

export interface SeededRandom {
  next(): number;
  int(minInclusive: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  hex(length: number): string;
}

/**
 * Derives a deterministic 32-bit unsigned seed from an integer seed and string salt,
 * ensuring role/language episodes remain reproducible across platforms and runtimes.
 */
export function deriveSeed(seed: number, salt: string): number {
  const digest = createHash("sha256").update(`${seed}:${salt}`).digest();
  return digest.readUInt32BE(0);
}

export function createRng(seed: number, salt = "default"): SeededRandom {
  let state = deriveSeed(seed, salt) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (minInclusive: number, maxInclusive: number): number => {
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + Math.floor(next() * span);
  };
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error("Cannot pick from empty array");
    return items[int(0, items.length - 1)]!;
  };
  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy;
  };
  const hex = (length: number): string => {
    const alphabet = "0123456789abcdef";
    let out = "";
    for (let i = 0; i < length; i += 1) out += alphabet[int(0, 15)]!;
    return out;
  };
  return { next, int, pick, shuffle, hex };
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}
