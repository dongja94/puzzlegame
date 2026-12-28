// 블록 줄 지우기 rules (port of the Android BlockShapes / BlocksRules / BlocksSave). Pure, no DOM.

export const BOARD = 8;
/** Board value of the stones pre-placed on hard. */
export const STONE = 100;

// ---------------------------------------------------------------- shapes (same ids as the Android app)
const norm = (c) => {
  const mx = Math.min(...c.map((p) => p[0])), my = Math.min(...c.map((p) => p[1]));
  return c.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
const rot = (c) => norm(c.map(([x, y]) => [-y, x]));
const mir = (c) => norm(c.map(([x, y]) => [-x, y]));

function orientations(base, mirror) {
  const out = new Map();
  let c = norm(base);
  for (let i = 0; i < 4; i++) {
    out.set(JSON.stringify(c), c);
    if (mirror) { const m = mir(c); if (!out.has(JSON.stringify(m))) out.set(JSON.stringify(m), m); }
    c = rot(c);
  }
  return [...out.values()];
}

const range = (n) => [...Array(n).keys()];
const FAMILY_DEFS = [
  [0, [[0, 0]]], // dot
  [0, [[0, 0], [1, 0]]], // domino
  [0, [[0, 0], [1, 0], [2, 0]]], // straight 3
  [0, [[0, 0], [1, 0], [0, 1]]], // small corner
  [1, [[0, 0], [1, 0], [2, 0], [3, 0]]], // straight 4
  [1, [[0, 0], [1, 0], [0, 1], [1, 1]]], // 2x2
  [1, [[0, 0], [0, 1], [0, 2], [1, 2]], true], // L / J
  [1, [[0, 0], [1, 0], [2, 0], [1, 1]]], // T
  [1, [[1, 0], [2, 0], [0, 1], [1, 1]], true], // S / Z
  [2, [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]], // straight 5
  [2, range(3).flatMap((y) => range(3).map((x) => [x, y]))], // 3x3
  [2, [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]]], // big corner
  [2, range(2).flatMap((y) => range(3).map((x) => [x, y]))], // 2x3
];

/** { id, family, group, cells: [[x,y]], w, h } */
export const SHAPES = [];
/** shape ids of each family */
export const FAMILIES = [];
for (const [f, [group, base, mirror]] of FAMILY_DEFS.entries()) {
  const ids = [];
  for (const cells of orientations(base, !!mirror)) {
    ids.push(SHAPES.length);
    SHAPES.push({ id: SHAPES.length, family: f, group, cells, w: Math.max(...cells.map((c) => c[0])) + 1, h: Math.max(...cells.map((c) => c[1])) + 1 });
  }
  FAMILIES.push(ids);
}
/** family indices of each group (0 small, 1 medium, 2 big) */
export const GROUPS = [0, 1, 2].map((g) => FAMILY_DEFS.map((d, i) => (d[0] === g ? i : -1)).filter((i) => i >= 0));

/** The shape with exactly these cells (any order / offset), for tests. */
export function findShape(cells) {
  const key = JSON.stringify(norm(cells));
  return SHAPES.find((s) => JSON.stringify(s.cells) === key);
}

// ---------------------------------------------------------------- seeded randomness
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n) => Math.floor(next() * n), pick: (arr) => arr[Math.floor(next() * arr.length)] };
}
/** Deterministic 32-bit mix of the game seed and a deal number. */
function mixSeed(seed, k) {
  let h = (Math.imul(seed | 0, 1000003) + Math.imul(k, 7919) + 17) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// ---------------------------------------------------------------- rules
export function canPlace(board, shape, x, y) {
  return shape.cells.every(([cx, cy]) => {
    const px = x + cx, py = y + cy;
    return px >= 0 && px < BOARD && py >= 0 && py < BOARD && board[py * BOARD + px] === 0;
  });
}

export function fitsAnywhere(board, shape) {
  for (let y = 0; y <= BOARD - shape.h; y++) for (let x = 0; x <= BOARD - shape.w; x++) if (canPlace(board, shape, x, y)) return true;
  return false;
}

export const fullRows = (b) => range(BOARD).filter((r) => range(BOARD).every((c) => b[r * BOARD + c] !== 0));
export const fullCols = (b) => range(BOARD).filter((c) => range(BOARD).every((r) => b[r * BOARD + c] !== 0));

/** Cells that full rows/columns would clear. */
export function clearCells(b) {
  const out = new Set();
  for (const r of fullRows(b)) for (let c = 0; c < BOARD; c++) out.add(r * BOARD + c);
  for (const c of fullCols(b)) for (let r = 0; r < BOARD; r++) out.add(r * BOARD + c);
  return out;
}

/** 1 line 20, 2 lines 60, 3 lines 120, 4 lines 200 … */
export const lineBonus = (lines) => 10 * lines * (lines + 1);
/** Extra points for the 2nd, 3rd … clearing placement in a row. */
export const comboBonus = (combo, lines) => (lines > 0 && combo >= 2 ? 10 * (combo - 1) * lines : 0);

export function withShape(board, shape, x, y) {
  const b = board.slice();
  for (const [cx, cy] of shape.cells) b[(y + cy) * BOARD + x + cx] = shape.family + 1;
  return b;
}

/** Deal number k (0-based): the same seed, board and k always give the same three shape ids. */
export function deal(p, board, k) {
  const rnd = rng(mixSeed(p.seed, k));
  const total = p.weights.reduce((a, b) => a + b, 0);
  const pick = () => {
    let r = rnd.int(total), g = 0;
    while (r >= p.weights[g]) { r -= p.weights[g]; g++; }
    return rnd.pick(FAMILIES[rnd.pick(GROUPS[g])]);
  };
  const t = [pick(), pick(), pick()];
  if (p.guarantee && !t.some((id) => fitsAnywhere(board, SHAPES[id]))) {
    const fitting = SHAPES.filter((s) => fitsAnywhere(board, s));
    if (fitting.length) {
      const small = fitting.filter((s) => s.group === 0);
      t[rnd.int(3)] = rnd.pick(small.length ? small : fitting).id;
    }
  }
  return t;
}

/** { board, tray, deals, score, combo, placed } */
export function initial(p) {
  const rnd = rng(mixSeed(p.seed, -1));
  const board = new Array(BOARD * BOARD).fill(0);
  let tries = 0, left = p.prefill;
  while (left > 0 && tries++ < 500) {
    const i = rnd.int(BOARD * BOARD);
    if (board[i] !== 0) continue;
    board[i] = STONE;
    // never start with a full line, and keep each line far from full
    const r = Math.floor(i / BOARD), c = i % BOARD;
    const rowCount = range(BOARD).filter((x) => board[r * BOARD + x] !== 0).length;
    const colCount = range(BOARD).filter((y) => board[y * BOARD + c] !== 0).length;
    if (rowCount > 2 || colCount > 2) { board[i] = 0; continue; }
    left--;
  }
  return { board, tray: deal(p, board, 0), deals: 1, score: 0, combo: 0, placed: 0 };
}

/** Places tray slot at (x, y): { state, cleared: [[cell, value]], lines, gained } or null. */
export function place(p, s, slot, x, y) {
  const id = s.tray[slot] ?? -1;
  if (id < 0) return null;
  const shape = SHAPES[id];
  if (!canPlace(s.board, shape, x, y)) return null;
  const b = withShape(s.board, shape, x, y);
  const lines = fullRows(b).length + fullCols(b).length;
  const clear = clearCells(b);
  const cleared = [...clear].map((i) => [i, b[i]]);
  for (const i of clear) b[i] = 0;
  const combo = lines > 0 ? s.combo + 1 : 0;
  const gained = shape.cells.length + lineBonus(lines) + comboBonus(combo, lines);
  let tray = s.tray.slice();
  tray[slot] = -1;
  let deals = s.deals;
  if (tray.every((t) => t < 0)) { tray = deal(p, b, deals); deals++; }
  return { state: { board: b, tray, deals, score: s.score + gained, combo, placed: s.placed + 1 }, cleared, lines, gained };
}

export const gameOver = (s) => !s.tray.some((id) => id >= 0 && fitsAnywhere(s.board, SHAPES[id]));

/** Puzzle JSON → params */
export function parse(o) {
  if (!Number.isInteger(o.seed) || !Number.isInteger(o.target) || !Array.isArray(o.weights) || o.weights.length !== 3) throw new Error('bad puzzle');
  return { seed: o.seed, target: o.target, prefill: o.prefill | 0, weights: o.weights.slice(), guarantee: !!o.guarantee };
}

export const encode = (s) => ({ board: s.board.slice(), tray: s.tray.slice(), deals: s.deals, score: s.score, combo: s.combo, placed: s.placed });

export function decode(o) {
  if (!o || !Array.isArray(o.board) || o.board.length !== BOARD * BOARD) throw new Error('bad save');
  if (!o.board.every((v) => Number.isInteger(v) && (v === 0 || v === STONE || (v >= 1 && v <= FAMILY_DEFS.length)))) throw new Error('bad save');
  if (!Array.isArray(o.tray) || o.tray.length !== 3 || !o.tray.every((t) => t === -1 || (Number.isInteger(t) && t >= 0 && t < SHAPES.length))) throw new Error('bad save');
  if (!Number.isInteger(o.deals)) throw new Error('bad save');
  const n = (v) => (Number.isInteger(v) ? v : 0);
  return { board: o.board.slice(), tray: o.tray.slice(), deals: o.deals, score: n(o.score), combo: n(o.combo), placed: n(o.placed) };
}
