// 화살표 탈출 generator (pure ES module) — port of ArrowGen in the Android app.
// Reverse construction: a line is added only when the ray from its head to the edge is clear of the lines
// added before it, so removing lines in reverse order always works. Tails are then stretched into holes
// as long as no later line's ray crosses them.
import { DX, DY, occupancy, canExit } from './arrow-rules.js';

export const COLORS = 10;

const SPECS = {
  easy: { size: 6, minLen: 2, maxLen: 4, limit: 0 },
  medium: { size: 8, minLen: 2, maxLen: 6, limit: 5 },
  hard: { size: 10, minLen: 2, maxLen: 8, limit: 3 },
};

/** mulberry32 seeded PRNG. */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  const shuffled = (arr) => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) { const j = int(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  return { next, int, shuffled };
}

const range = (n) => Array.from({ length: n }, (_, i) => i);

export function build(sp, r) {
  const n = sp.size;
  const occ = new Array(n * n).fill(-1);
  const bodies = [];
  const dirs = [];
  const rays = [];
  const inside = (x, y) => x >= 0 && x < n && y >= 0 && y < n;
  const freeNeighbours = (c) => [0, 1, 2, 3].filter((d) => {
    const x = (c % n) + DX[d];
    const y = Math.floor(c / n) + DY[d];
    return inside(x, y) && occ[y * n + x] < 0;
  }).length;

  let progress = true;
  while (progress) {
    progress = false;
    for (const head of r.shuffled(range(n * n))) {
      if (occ[head] >= 0) continue;
      for (const d of r.shuffled([0, 1, 2, 3])) {
        const hx = head % n;
        const hy = Math.floor(head / n);
        // the ray must be empty right now
        const ray = new Set();
        let x = hx + DX[d], y = hy + DY[d], ok = true;
        while (inside(x, y)) {
          if (occ[y * n + x] >= 0) { ok = false; break; }
          ray.add(y * n + x);
          x += DX[d]; y += DY[d];
        }
        if (!ok) continue;
        const bx = hx - DX[d], by = hy - DY[d];
        if (!inside(bx, by) || occ[by * n + bx] >= 0) continue;
        const path = [head, by * n + bx];
        const target = sp.minLen + r.int(sp.maxLen - sp.minLen + 1);
        let lastDir = d;
        while (path.length < target) {
          const cur = path[path.length - 1];
          const options = [];
          for (let k = 0; k < 4; k++) {
            // walking from head towards tail, so the step direction is reversed
            const nx = (cur % n) - DX[k], ny = Math.floor(cur / n) - DY[k];
            const c = ny * n + nx;
            if (inside(nx, ny) && occ[c] < 0 && !path.includes(c) && !ray.has(c)) options.push([k, c]);
          }
          if (!options.length) break;
          // prefer bends, and cells that would otherwise become hard to fill
          let pick = null, pickScore = Infinity;
          for (const [k, c] of options) {
            const score = (k !== lastDir ? 0 : 1.2) + freeNeighbours(c) * 0.5 + r.next() * 1.5;
            if (score < pickScore) { pickScore = score; pick = [k, c]; }
          }
          lastDir = pick[0];
          path.push(pick[1]);
        }
        const id = bodies.length;
        const cells = path.slice().reverse();
        for (const c of cells) occ[c] = id;
        bodies.push(cells);
        dirs.push(d);
        rays.push(ray);
        progress = true;
        break;
      }
    }
  }

  // stretch tails into holes: never onto this line's own ray or the ray of a later line
  let grown = true;
  while (grown) {
    grown = false;
    for (const hole of r.shuffled(range(n * n))) {
      if (occ[hole] >= 0) continue;
      const hx = hole % n, hy = Math.floor(hole / n);
      const cands = [];
      for (let d = 0; d < 4; d++) {
        const x = hx + DX[d], y = hy + DY[d];
        if (!inside(x, y)) continue;
        const id = occ[y * n + x];
        if (id < 0 || bodies[id][0] !== y * n + x || bodies[id].length >= sp.maxLen + 2) continue;
        if (rays[id].has(hole)) continue;
        let crossed = false;
        for (let j = id + 1; j < bodies.length; j++) if (rays[j].has(hole)) { crossed = true; break; }
        if (crossed) continue;
        cands.push(id);
      }
      if (!cands.length) continue;
      const id = cands[r.int(cands.length)];
      bodies[id].unshift(hole);
      occ[hole] = id;
      grown = true;
    }
  }

  const arrows = bodies.map((cells, id) => ({ id, cells, dir: dirs[id], c: r.int(COLORS) }));
  return recolor(arrows, n, r);
}

/** Neighbouring lines get different colours so tangles stay readable. */
function recolor(arrows, n, r) {
  const owner = new Array(n * n).fill(-1);
  for (const a of arrows) for (const c of a.cells) owner[c] = a.id;
  const colors = new Array(arrows.length).fill(-1);
  for (const a of arrows) {
    const used = new Set();
    for (const c of a.cells) for (let d = 0; d < 4; d++) {
      const x = (c % n) + DX[d], y = Math.floor(c / n) + DY[d];
      if (x >= 0 && x < n && y >= 0 && y < n) {
        const o = owner[y * n + x];
        if (o >= 0 && o !== a.id && colors[o] >= 0) used.add(colors[o]);
      }
    }
    const free = range(COLORS).filter((k) => !used.has(k));
    colors[a.id] = free.length ? free[r.int(free.length)] : r.int(COLORS);
  }
  return arrows.map((a) => ({ ...a, c: colors[a.id] }));
}

export function generate(level, seed) {
  const sp = SPECS[level];
  if (!sp) throw new Error(`unknown level ${level}`);
  const r = rng(seed);
  const n = sp.size;
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < 24; i++) {
    const arrows = build(sp, r);
    const filled = arrows.reduce((s, a) => s + a.cells.length, 0) / (n * n);
    const occ = occupancy(n, n, arrows, arrows.map((a) => a.id));
    const free = arrows.filter((a) => canExit(n, n, occ, a)).length / arrows.length;
    // dense boards where only a few lines can leave at first
    const score = filled * 2 - free + (filled >= 0.85 ? 1 : 0);
    if (score > bestScore) { bestScore = score; best = arrows; }
  }
  // shuffle so the insertion order (which is a solution) isn't visible in the data
  const arrows = r.shuffled(best);
  return {
    w: n, h: n, limit: sp.limit,
    arrows: arrows.map((a) => ({ cells: a.cells.slice(), d: a.dir, c: a.c })),
  };
}
