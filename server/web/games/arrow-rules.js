// 화살표 탈출 rules (pure, no DOM) — same as ArrowRules in the Android app.
// Directions: 0=up 1=right 2=down 3=left. An arrow: { id, cells: [y*w+x … tail→head], dir, c }.
// State: { alive: [ids still on the board] (sorted), moves }. Mistakes / hints live outside the undo history.
export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

export function occupancy(w, h, arrows, alive) {
  const occ = new Array(w * h).fill(-1);
  const set = alive instanceof Set ? alive : new Set(alive);
  for (const a of arrows) if (set.has(a.id)) for (const c of a.cells) occ[c] = a.id;
  return occ;
}

/** Cells from just ahead of the head to the board edge. */
export function ray(w, h, a) {
  const out = [];
  const head = a.cells[a.cells.length - 1];
  let x = (head % w) + DX[a.dir];
  let y = Math.floor(head / w) + DY[a.dir];
  while (x >= 0 && x < w && y >= 0 && y < h) {
    out.push(y * w + x);
    x += DX[a.dir];
    y += DY[a.dir];
  }
  return out;
}

/** { steps: free cells ahead before another arrow, clear: whether the way out is open }. */
export function look(w, h, occ, a) {
  const r = ray(w, h, a);
  for (let i = 0; i < r.length; i++) if (occ[r[i]] >= 0 && occ[r[i]] !== a.id) return { steps: i, clear: false };
  return { steps: r.length, clear: true };
}

export const canExit = (w, h, occ, a) => look(w, h, occ, a).clear;

export function parse(puzzle) {
  const { w, h } = puzzle;
  if (!Number.isInteger(w) || !Number.isInteger(h) || !Array.isArray(puzzle.arrows)) throw new Error('bad puzzle');
  const arrows = puzzle.arrows.map((o, i) => ({ id: i, cells: o.cells.slice(), dir: o.d, c: o.c }));
  return { w, h, limit: puzzle.limit || 0, arrows, initial: { alive: arrows.map((a) => a.id), moves: 0 } };
}

/**
 * Swipes arrow [id] in [dir]:
 *  { kind: 'wrong' }                       wrong direction (shake, no penalty)
 *  { kind: 'exit', state, steps }          slid out
 *  { kind: 'blocked', steps }              bumped into another arrow (counts as a mistake)
 *  null                                    not on the board
 */
export function swipe(w, h, arrows, s, id, dir) {
  if (!s.alive.includes(id)) return null;
  const a = arrows[id];
  if (dir !== a.dir) return { kind: 'wrong' };
  const { steps, clear } = look(w, h, occupancy(w, h, arrows, s.alive), a);
  if (clear) return { kind: 'exit', steps, state: { alive: s.alive.filter((x) => x !== id), moves: s.moves + 1 } };
  return { kind: 'blocked', steps };
}

/** First arrow that can leave now, or null. */
export function hint(w, h, arrows, s, skip = new Set()) {
  const occ = occupancy(w, h, arrows, s.alive);
  return arrows.find((a) => s.alive.includes(a.id) && !skip.has(a.id) && canExit(w, h, occ, a)) || null;
}

/** Progress for "이어서 하기" (same shape as the app's ArrowSave). */
export function encode(s, mistakes, hints) {
  return { alive: s.alive.slice().sort((a, b) => a - b), moves: s.moves, mistakes, hints };
}

export function decode(o, arrows) {
  if (!o || !Array.isArray(o.alive)) throw new Error('bad save');
  const ids = new Set(arrows.map((a) => a.id));
  const alive = [...new Set(o.alive)];
  if (!alive.every((x) => ids.has(x))) throw new Error('bad ids');
  alive.sort((a, b) => a - b);
  const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { state: { alive, moves: int(o.moves) }, mistakes: int(o.mistakes), hints: int(o.hints) };
}
