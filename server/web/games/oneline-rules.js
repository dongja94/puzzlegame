// 한붓그리기 rules (port of the Android OneLineRules / OneLineSave). Pure, no DOM.

/** Puzzle JSON → { w, h, tiles: bool[], start, solution, tileCount } */
export function parse(o) {
  const w = o.w, h = o.h;
  if (!Number.isInteger(w) || !Number.isInteger(h) || !Array.isArray(o.tiles) || o.tiles.length !== h) throw new Error('bad puzzle');
  const tiles = [];
  for (let i = 0; i < w * h; i++) tiles.push(o.tiles[Math.floor(i / w)][i % w] === '#');
  return { w, h, tiles, start: o.start, solution: o.solution.slice(), tileCount: tiles.filter(Boolean).length };
}

export const isTile = (p, c) => Number.isInteger(c) && c >= 0 && c < p.tiles.length && p.tiles[c];

export function adjacent(p, a, b) {
  return Math.abs((a % p.w) - (b % p.w)) + Math.abs(Math.floor(a / p.w) - Math.floor(b / p.w)) === 1;
}

/**
 * The path after the finger touches [cell]: a tile already on the path cuts the path back to it,
 * a free tile next to the end extends it. Anything else returns the same path object.
 */
export function touch(p, path, cell) {
  if (!isTile(p, cell)) return path;
  const idx = path.indexOf(cell);
  if (idx >= 0) return idx === path.length - 1 ? path : path.slice(0, idx + 1);
  if (path.length && adjacent(p, path[path.length - 1], cell)) return [...path, cell];
  return path;
}

export const solved = (p, path) => path.length === p.tileCount;

/** Length of the longest prefix of path that agrees with the stored solution. */
export function agreeing(p, path) {
  let k = 0;
  while (k < path.length && k < p.solution.length && path[k] === p.solution[k]) k++;
  return k;
}

/** Hint: cut back to the agreeing prefix (at least the start) and the next 3 cells of the solution. */
export function hint(p, path) {
  const k = Math.max(1, agreeing(p, path));
  return { path: k < path.length ? path.slice(0, k) : path, cells: p.solution.slice(k, k + 3) };
}

/** True when the path is a real stroke: from the start, one neighbour at a time, never twice on a tile. */
export function validPath(p, path) {
  if (!Array.isArray(path) || !path.length || path[0] !== p.start) return false;
  if (!path.every((c) => isTile(p, c)) || new Set(path).size !== path.length) return false;
  for (let i = 1; i < path.length; i++) if (!adjacent(p, path[i - 1], path[i])) return false;
  return true;
}

export const encode = (path, hints) => ({ path: path.slice(), hints });

export function decode(o, p) {
  if (!o || !validPath(p, o.path)) throw new Error('bad save');
  return { path: o.path.slice(), hints: Number.isInteger(o.hints) ? o.hints : 0 };
}
