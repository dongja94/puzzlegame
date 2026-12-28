// 조각 채우기 — puzzle generator (pure ES module). Port of Android PolyGen: the board is partitioned into
// connected pieces by construction, so the puzzle always has a solution. Same seed → same puzzle.
import { SQUARE, TRI, key, sortCells, orientations, freeKey, boardCells, sameShape } from './poly-rules.js';

function prng(seed) {
  // mix the seed first so that neighbouring seeds don't start alike
  let a = Number(seed) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) >>> 0;
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0;
  a = (a ^ (a >>> 16)) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next(); next();
  return next;
}

const Spec = (tri, w, h, minS, maxS, minK, maxK) => ({ tri, w, h, minS, maxS, minK, maxK });

function spec(level, rnd, int) {
  if (level === 'hard') {
    const r = int(4);
    if (r === 0) return Spec(false, 6, 7, 4, 5, 9, 10);
    if (r === 1) return Spec(false, 7, 7, 4, 5, 10, 11);
    return Spec(true, 7, 7, 4, 6, 9, 11);
  }
  if (level === 'medium') return rnd() < 0.5 ? Spec(false, 5, 6, 4, 5, 6, 7) : Spec(true, 5, 5, 3, 5, 6, 7);
  return Spec(false, 4, 5, 4, 5, 4, 5);
}

/**
 * Random partition into connected pieces of minS..maxS cells: grow each piece from the free cell with the
 * fewest free neighbours, preferring cells that would otherwise be cut off. A piece that cannot reach minS
 * merges into a neighbour if that stays within maxS; otherwise the attempt fails (null).
 */
function partition(lat, board, minS, maxS, rnd, int) {
  const free = new Map(board.map((c) => [key(c), c])); // insertion-ordered like LinkedHashSet
  const owner = new Map();
  const pieces = [];
  const freeNb = (c) => lat.neighbors(c).reduce((n, x) => n + (free.has(key(x)) ? 1 : 0), 0);
  while (free.size) {
    let minNb = Infinity;
    for (const c of free.values()) minNb = Math.min(minNb, freeNb(c));
    const seeds = [...free.values()].filter((c) => freeNb(c) === minNb);
    const seed = seeds[int(seeds.length)];
    const target = minS + int(maxS - minS + 1);
    const piece = [seed];
    free.delete(key(seed));
    while (piece.length < target) {
      const fr = new Map();
      for (const c of piece) for (const n of lat.neighbors(c)) if (free.has(key(n))) fr.set(key(n), n);
      const frontier = [...fr.values()];
      if (!frontier.length) break;
      let next;
      if (int(10) < 7) {
        const m = Math.min(...frontier.map(freeNb));
        const best = frontier.filter((c) => freeNb(c) === m);
        next = best[int(best.length)];
      } else {
        next = frontier[int(frontier.length)];
      }
      piece.push(next);
      free.delete(key(next));
    }
    if (piece.length < minS) {
      const hosts = [...new Set(piece.flatMap((c) => lat.neighbors(c)).map((n) => owner.get(key(n))).filter((o) => o !== undefined))]
        .filter((o) => pieces[o].length + piece.length <= maxS);
      if (!hosts.length) return null;
      const o = hosts[int(hosts.length)];
      pieces[o].push(...piece);
      for (const c of piece) owner.set(key(c), o);
      continue;
    }
    for (const c of piece) owner.set(key(c), pieces.length);
    pieces.push(piece);
  }
  return pieces;
}

/** 0 is ideal: few repeated shapes, at most one straight bar, enough variety. */
function score(lat, parts) {
  const counts = new Map();
  for (const p of parts) { const k = freeKey(lat, p); counts.set(k, (counts.get(k) || 0) + 1); }
  let sc = 0;
  for (const n of counts.values()) sc += Math.max(0, n - 2) * 3;
  if (lat === SQUARE) {
    const bars = parts.filter((p) => p.every((c) => c[0] === p[0][0]) || p.every((c) => c[1] === p[0][1])).length;
    sc += Math.max(0, bars - 1) * 2;
  }
  if (counts.size * 2 < parts.length + 1) sc += 2;
  return sc;
}

const flat = (cells) => cells.flatMap((c) => [c[0], c[1], c[2]]);

export function generate(level, seed) {
  const rnd = prng(seed);
  const int = (n) => Math.floor(rnd() * n);
  const sp = spec(level, rnd, int);
  const lat = sp.tri ? TRI : SQUARE;
  const board = boardCells(sp.tri, sp.w, sp.h);
  let best = null, bestScore = Infinity;
  for (let attempts = 0; attempts < 1500 && bestScore > 0; attempts++) {
    const parts = partition(lat, board, sp.minS, sp.maxS, rnd, int);
    if (!parts || parts.length < sp.minK || parts.length > sp.maxK) continue;
    const sc = score(lat, parts);
    if (sc < bestScore) { best = parts; bestScore = sc; }
  }
  for (let guard = 0; !best && guard < 100000; guard++) best = partition(lat, board, sp.minS, sp.maxS, rnd, int);
  if (!best) throw new Error('could not partition the board');

  // shuffle (Fisher–Yates)
  const order = best.slice();
  for (let i = order.length - 1; i > 0; i--) { const j = int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  const solution = order.map(sortCells);
  const pieces = solution.map((cells) => {
    const all = orientations(lat, cells);
    // show the piece turned differently from how it sits in the solution, when it can be
    const norm = lat.normalize(cells);
    let other = all.filter((o) => !sameShape(o, norm));
    if (!other.length) other = all;
    return other[int(other.length)];
  });
  return {
    grid: sp.tri ? 'tri' : 'square',
    w: sp.w,
    h: sp.h,
    board: flat(board),
    pieces: pieces.map(flat),
    solution: solution.map(flat),
  };
}
