// 조각 채우기 — pure lattice geometry and rules (no DOM). Port of Android poly/Poly.kt.
// A cell is [a, b, c]. Square grid: (a, b) = (x, y), c = 0. Triangle grid: floors of the three
// directional coordinates; a + b + c is -1 (pointing up) or -2 (pointing down).

export const key = (c) => `${c[0]},${c[1]},${c[2]}`;
const cmp = (p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2];
export const sortCells = (cells) => cells.slice().sort(cmp);

const centerOf = (poly) => ({ x: poly.reduce((s, p) => s + p.x, 0) / poly.length, y: poly.reduce((s, p) => s + p.y, 0) / poly.length });

export const SQUARE = {
  name: 'square',
  turns: 4,
  rot: (c) => [-c[1], c[0], 0],
  flip: (c) => [-c[0], c[1], 0],
  neighbors: (c) => [[c[0] + 1, c[1], 0], [c[0] - 1, c[1], 0], [c[0], c[1] + 1, 0], [c[0], c[1] - 1, 0]],
  polygon: (c) => [{ x: c[0], y: c[1] }, { x: c[0] + 1, y: c[1] }, { x: c[0] + 1, y: c[1] + 1 }, { x: c[0], y: c[1] + 1 }],
  shift: (from, to) => [to[0] - from[0], to[1] - from[1], 0],
  normalize(cells) {
    const ma = Math.min(...cells.map((c) => c[0]));
    const mb = Math.min(...cells.map((c) => c[1]));
    return sortCells(cells.map((c) => [c[0] - ma, c[1] - mb, 0]));
  },
};

const TH = Math.sqrt(3) / 2;
const vertex = (f1, f2, f3) => ({ x: (f2 - f3) / 2, y: f1 * TH });
const isUp = (c) => c[0] + c[1] + c[2] === -1;

/**
 * Triangular lattice: f1 = y/h, f2 = x - y/√3, f3 = -x - y/√3. Rotating by 60° maps a cell to
 * (-c-1, -a-1, -b-1); mirroring x maps (a, b, c) to (a, c, b).
 */
export const TRI = {
  name: 'tri',
  turns: 6,
  isUp,
  rot: (c) => [-c[2] - 1, -c[0] - 1, -c[1] - 1],
  flip: (c) => [c[0], c[2], c[1]],
  neighbors: (c) => (isUp(c)
    ? [[c[0] - 1, c[1], c[2]], [c[0], c[1] - 1, c[2]], [c[0], c[1], c[2] - 1]]
    : [[c[0] + 1, c[1], c[2]], [c[0], c[1] + 1, c[2]], [c[0], c[1], c[2] + 1]]),
  polygon: (c) => (isUp(c)
    ? [vertex(c[0], c[1], c[2] + 1), vertex(c[0], c[1] + 1, c[2]), vertex(c[0] + 1, c[1], c[2])]
    : [vertex(c[0] + 1, c[1] + 1, c[2]), vertex(c[0] + 1, c[1], c[2] + 1), vertex(c[0], c[1] + 1, c[2] + 1)]),
  shift(from, to) {
    const t = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    return t[0] + t[1] + t[2] === 0 ? t : null;
  },
  normalize(cells) {
    const ta = -Math.min(...cells.map((c) => c[0]));
    const tc = -Math.min(...cells.map((c) => c[2]));
    const tb = -ta - tc;
    return sortCells(cells.map((c) => [c[0] + ta, c[1] + tb, c[2] + tc]));
  },
};

for (const L of [SQUARE, TRI]) {
  L.move = (c, t) => [c[0] + t[0], c[1] + t[1], c[2] + t[2]];
  L.center = (c) => centerOf(L.polygon(c));
}

export const latticeOf = (grid) => (grid === 'tri' ? TRI : SQUARE);

export const rotate = (lat, shape) => lat.normalize(shape.map(lat.rot));
export const flip = (lat, shape) => lat.normalize(shape.map(lat.flip));
const shapeKey = (s) => s.map(key).join(';');
export const sameShape = (a, b) => shapeKey(a) === shapeKey(b);
export const sameCells = (a, b) => a.length === b.length && shapeKey(sortCells(a)) === shapeKey(sortCells(b));

/** Every distinct orientation (rotations and mirror images), normalized. */
export function orientations(lat, shape) {
  const out = new Map();
  let s = lat.normalize(shape);
  for (let m = 0; m < 2; m++) {
    for (let r = 0; r < lat.turns; r++) {
      out.set(shapeKey(s), s);
      s = rotate(lat, s);
    }
    s = flip(lat, s);
  }
  return [...out.values()];
}

/** Same key for shapes equal up to rotation, mirroring and translation. */
export function freeKey(lat, shape) {
  return orientations(lat, shape).map(shapeKey).sort()[0];
}

export function center(lat, cells) {
  const cs = cells.map(lat.center);
  return { x: cs.reduce((s, p) => s + p.x, 0) / cs.length, y: cs.reduce((s, p) => s + p.y, 0) / cs.length };
}

/** All translations of shape on the board that avoid occupied cells (Sets of keys). */
export function placements(lat, shape, boardSet, occupied) {
  const first = shape[0];
  const out = [];
  for (const bk of boardSet) {
    const b = bk.split(',').map(Number);
    const t = lat.shift(first, b);
    if (!t) continue;
    const cells = shape.map((c) => lat.move(c, t));
    if (cells.every((c) => boardSet.has(key(c)) && !occupied.has(key(c)))) out.push(cells);
  }
  return out;
}

export function connected(lat, cells) {
  if (!cells.length) return false;
  const set = new Set(cells.map(key));
  const seen = new Set();
  const stack = [cells[0]];
  while (stack.length) {
    const c = stack.pop();
    const k = key(c);
    if (seen.has(k)) continue;
    seen.add(k);
    for (const n of lat.neighbors(c)) if (set.has(key(n)) && !seen.has(key(n))) stack.push(n);
  }
  return seen.size === set.size;
}

/** Square: w×h rectangle. Triangle: big triangle of side w (w² small triangles), apex up. */
export function boardCells(tri, w, h) {
  if (!tri) {
    const out = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push([x, y, 0]);
    return out;
  }
  const n = w;
  const out = [];
  for (let a = -n; a <= -1; a++) {
    for (let c = -n; c <= -1; c++) {
      for (const sum of [-1, -2]) {
        const b = sum - a - c;
        if (b <= n - 1) out.push([a, b, c]);
      }
    }
  }
  return out.sort((p, q) => p[0] - q[0] || TRI.center(p).x - TRI.center(q).x);
}

const cellsOf = (flat) => {
  const out = [];
  for (let i = 0; i + 2 < flat.length; i += 3) out.push([flat[i] | 0, flat[i + 1] | 0, flat[i + 2] | 0]);
  return out;
};

/** Puzzle JSON → { lat, tri, label, board, boardSet, pieces, solution }. */
export function parse(data) {
  const tri = data.grid === 'tri';
  const w = data.w | 0, h = data.h | 0;
  const board = cellsOf(data.board);
  const pieces = data.pieces.map(cellsOf);
  const solution = data.solution.map(cellsOf);
  if (!board.length || !pieces.length || pieces.length !== solution.length) throw new Error('bad poly puzzle');
  return {
    lat: tri ? TRI : SQUARE,
    tri,
    label: tri ? `한 변 ${w} 삼각형` : `${w}×${h} 사각형`,
    board,
    boardSet: new Set(board.map(key)),
    pieces,
    solution,
  };
}

/** state: { shapes: [cells], placed: { [i]: cells }, moves, hints } */
export const initialState = (p) => ({ shapes: p.pieces.map((s) => s.map((c) => c.slice())), placed: {}, moves: 0, hints: 0 });

export const placedCount = (s) => Object.values(s.placed).reduce((n, cs) => n + cs.length, 0);
/** Placements never overlap, so the board is full exactly when the placed cell count matches. */
export const solved = (p, s) => placedCount(s) === p.board.length;

export function occupiedExcept(s, i) {
  const out = new Set();
  for (const [k, cs] of Object.entries(s.placed)) if (Number(k) !== i) for (const c of cs) out.add(key(c));
  return out;
}

/** The free spot for shape whose centre is closest to target (lattice units), within maxDist. */
export function nearestPlacement(p, s, i, shape, target, maxDist) {
  let best = null, bd = Infinity;
  for (const cand of placements(p.lat, shape, p.boardSet, occupiedExcept(s, i))) {
    const c = center(p.lat, cand);
    const d = Math.hypot(c.x - target.x, c.y - target.y);
    if (d < bd) { bd = d; best = cand; }
  }
  return best && bd <= maxDist ? best : null;
}

/** Rotates/flips piece i (op: 'rotate' | 'flip'); a piece on the board stays if the new shape fits nearby. */
export function transform(p, s, i, op) {
  if (solved(p, s) || i < 0 || i >= s.shapes.length) return null;
  const shape = op === 'flip' ? flip(p.lat, s.shapes[i]) : rotate(p.lat, s.shapes[i]);
  const placed = { ...s.placed };
  const old = placed[i];
  delete placed[i];
  if (old) {
    const spot = nearestPlacement(p, s, i, shape, center(p.lat, old), 1.6);
    if (spot) placed[i] = spot;
  }
  const shapes = s.shapes.slice();
  shapes[i] = shape;
  return { ...s, shapes, placed };
}

/** Drops piece i with its centre at target (lattice units): snaps to the nearest free spot or returns it to the tray. */
export function drop(p, s, i, target) {
  const spot = nearestPlacement(p, s, i, s.shapes[i], target, 0.9);
  const placed = { ...s.placed };
  delete placed[i];
  if (spot) placed[i] = spot;
  const was = s.placed[i];
  if (!spot && !was) return null;
  if (spot && was && sameCells(spot, was)) return null;
  return { ...s, placed, moves: s.moves + (spot ? 1 : 0) };
}

/** Puts one piece where the generator's solution has it, clearing anything in the way. Returns { state, piece } or null. */
export function hint(p, s) {
  if (solved(p, s)) return null;
  const i = p.solution.findIndex((sol, k) => !(s.placed[k] && sameCells(s.placed[k], sol)));
  if (i < 0) return null;
  const sol = p.solution[i];
  const solSet = new Set(sol.map(key));
  const placed = {};
  for (const [k, cs] of Object.entries(s.placed)) {
    if (Number(k) !== i && !cs.some((c) => solSet.has(key(c)))) placed[k] = cs;
  }
  placed[i] = sol.map((c) => c.slice());
  const shapes = s.shapes.slice();
  shapes[i] = p.lat.normalize(sol);
  return { state: { ...s, shapes, placed, hints: s.hints + 1 }, piece: i };
}

// ---- save ("이어서 하기"), same shape as Android PolySave
export function encode(s) {
  const placed = {};
  for (const [k, cs] of Object.entries(s.placed)) placed[k] = cs.map((c) => c.slice());
  return { shapes: s.shapes.map((cs) => cs.map((c) => c.slice())), placed, moves: s.moves, hints: s.hints };
}

export function decode(o, p) {
  if (!o || !Array.isArray(o.shapes) || o.shapes.length !== p.pieces.length) throw new Error('bad save');
  const toCells = (a) => a.map((c) => { if (!Array.isArray(c) || c.length !== 3) throw new Error('bad save'); return c.map((v) => v | 0); });
  const shapes = o.shapes.map(toCells);
  shapes.forEach((s, i) => { if (s.length !== p.pieces[i].length) throw new Error('bad save'); });
  const placed = {};
  const used = new Set();
  for (const [k, cs] of Object.entries(o.placed || {})) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= shapes.length) throw new Error('bad save');
    const cells = toCells(cs);
    if (cells.length !== shapes[i].length) throw new Error('bad save');
    for (const c of cells) {
      if (!p.boardSet.has(key(c)) || used.has(key(c))) throw new Error('bad save');
      used.add(key(c));
    }
    placed[i] = cells;
  }
  return { shapes, placed, moves: Number(o.moves) || 0, hints: Number(o.hints) || 0 };
}
