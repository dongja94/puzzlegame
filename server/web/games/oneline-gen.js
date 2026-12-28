// 한붓그리기 generator (port of the Android OneLineGen): punch a few holes into an n×n board, then find a
// Hamiltonian path with a depth-first search (Warnsdorff ordering, random tie-breaks, dead-end pruning).
// Pure and deterministic: the same (level, seed) always gives the same puzzle.

/** mulberry32 — small seeded PRNG */
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
  };
}

export const SPECS = {
  easy: { size: 5, minTiles: 20, maxHoles: 4 },
  medium: { size: 7, minTiles: 40, maxHoles: 7 },
  hard: { size: 9, minTiles: 65, maxHoles: 11 },
};

function neighbours(n, c) {
  const x = c % n, y = Math.floor(c / n);
  const out = [];
  if (y > 0) out.push(c - n);
  if (x < n - 1) out.push(c + 1);
  if (y < n - 1) out.push(c + n);
  if (x > 0) out.push(c - 1);
  return out;
}

function connected(n, tiles) {
  const first = tiles.indexOf(true);
  if (first < 0) return false;
  const seen = new Array(tiles.length).fill(false);
  const stack = [first];
  seen[first] = true;
  let count = 1;
  while (stack.length) {
    const c = stack.pop();
    for (const nb of neighbours(n, c)) if (tiles[nb] && !seen[nb]) { seen[nb] = true; count++; stack.push(nb); }
  }
  return count === tiles.filter(Boolean).length;
}

function search(n, tiles, start, rnd) {
  const total = tiles.filter(Boolean).length;
  const free = tiles.slice();
  const nbs = Array.from({ length: n * n }, (_, i) => neighbours(n, i));
  const path = [];
  let budget = 40000;
  const degree = (c) => { let d = 0; for (const x of nbs[c]) if (free[x]) d++; return d; };
  // a free tile that can never be reached, or two path ends besides the head, means no way through
  const hopeless = (head) => {
    let ones = 0;
    for (let c = 0; c < free.length; c++) if (free[c]) {
      const nextToHead = nbs[c].includes(head);
      const d = degree(c);
      if (d === 0 && !nextToHead) return true;
      if (d === 1 && !nextToHead && ++ones > 1) return true;
    }
    return false;
  };
  const dfs = (c) => {
    if (--budget < 0) return false;
    free[c] = false;
    path.push(c);
    if (path.length === total) return true;
    if (!hopeless(c)) {
      const opts = nbs[c].filter((x) => free[x]).map((x) => [x, degree(x) * 10 + rnd.int(10)]).sort((a, b) => a[1] - b[1]);
      for (const [nb] of opts) if (dfs(nb)) return true;
    }
    path.pop();
    free[c] = true;
    return false;
  };
  return dfs(start) ? path.slice() : null;
}

function attempt(sp, rnd) {
  const n = sp.size, total = n * n;
  const tiles = new Array(total).fill(true);
  const holeCount = rnd.int(Math.min(sp.maxHoles, total - sp.minTiles) + 1);
  let placed = 0, guard = 0;
  while (placed < holeCount && guard++ < 200) {
    const c = rnd.int(total);
    if (!tiles[c]) continue;
    tiles[c] = false;
    if (connected(n, tiles)) placed++; else tiles[c] = true;
  }
  // checkerboard parity: the two colours may differ by at most one
  let black = 0, white = 0;
  for (let c = 0; c < total; c++) if (tiles[c]) { if (((c % n) + Math.floor(c / n)) % 2 === 0) black++; else white++; }
  if (Math.abs(black - white) > 1) return null;
  const starts = rnd.shuffle([...Array(total).keys()].filter((c) =>
    tiles[c] && (black === white || ((((c % n) + Math.floor(c / n)) % 2 === 0) === (black > white)))));
  for (const s of starts.slice(0, 3)) {
    const path = search(n, tiles, s, rnd);
    if (path) return { w: n, h: n, tiles, start: s, solution: path };
  }
  return null;
}

function score(p) {
  const s = p.solution;
  let turns = 0;
  for (let i = 1; i < s.length - 1; i++) if (s[i] - s[i - 1] !== s[i + 1] - s[i]) turns++;
  const sx = p.start % p.w, sy = Math.floor(p.start / p.w);
  const corner = (sx === 0 || sx === p.w - 1) && (sy === 0 || sy === p.h - 1);
  const holes = p.w * p.h - p.tiles.filter(Boolean).length;
  return turns / s.length + (corner ? 0 : 0.15) + (holes > 0 ? 0.1 : 0);
}

function serpentine(n) {
  const sol = [];
  for (let y = 0; y < n; y++) for (let i = 0; i < n; i++) sol.push(y * n + (y % 2 === 0 ? i : n - 1 - i));
  return { w: n, h: n, tiles: new Array(n * n).fill(true), start: sol[0], solution: sol };
}

/** Same JSON as the Android OneLinePuzzle.toJson(): { w, h, tiles: ["##.#", …], start, solution: [cells] }. */
export function toJson(p) {
  const rows = [];
  for (let y = 0; y < p.h; y++) {
    let r = '';
    for (let x = 0; x < p.w; x++) r += p.tiles[y * p.w + x] ? '#' : '.';
    rows.push(r);
  }
  return { w: p.w, h: p.h, tiles: rows, start: p.start, solution: p.solution.slice() };
}

export function generate(level, seed) {
  const sp = SPECS[level] || SPECS.easy;
  const rnd = makeRng(seed);
  // the Android version stops after ~300ms; here the attempt count bounds the time instead (deterministic)
  let best = null, bestScore = -1, found = 0, attempts = 0;
  while (attempts < 400 && (best === null || found < 8)) {
    attempts++;
    const p = attempt(sp, rnd);
    if (!p) continue;
    found++;
    const sc = score(p);
    if (sc > bestScore) { best = p; bestScore = sc; }
  }
  return toJson(best || serpentine(sp.size));
}
