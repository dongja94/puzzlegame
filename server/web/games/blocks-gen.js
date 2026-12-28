// 블록 줄 지우기 "puzzle" (port of the Android BlocksGen): the level parameters plus a seed.
// Every deal is derived from that seed, the board and the deal number (see blocks-rules.js).

export function params(level, seed) {
  switch (level) {
    case 'medium': return { level, seed, target: 3000, prefill: 0, weights: [3, 4, 2], guarantee: false };
    case 'hard': return { level, seed, target: 5000, prefill: 6, weights: [2, 4, 4], guarantee: false };
    default: return { level: 'easy', seed, target: 1500, prefill: 0, weights: [5, 3, 1], guarantee: true };
  }
}

/** Same JSON as the Android BlocksGen.generate(): { level, seed, target, prefill, weights, guarantee }. */
export function generate(level, seed) {
  // spread the request seed into a 31-bit game seed (deterministic)
  let s = (seed >>> 0) ^ 0x9e3779b9;
  s = Math.imul(s ^ (s >>> 16), 0x85ebca6b) >>> 0;
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0;
  return params(level, (s ^ (s >>> 16)) & 0x7fffffff);
}
