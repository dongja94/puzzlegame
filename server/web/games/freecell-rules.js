// FreeCell rules (port of FreeCellRules in the Android app).
// state: { tableau: [[codes]] (8 columns, all face up), cells: [code|null], found: [top rank per suit], moves }
// selection: { t: 'tab', col, index } | { t: 'cell', i }
import { clone, isRed, rankOf, suitIndex, SUITS, assertSameCards, foundationCards, isInt } from './cards-rules-common.js';

export function fromPuzzle(p) {
  return autoplay({
    tableau: p.tableau.map((c) => c.slice()),
    cells: Array(p.freeCells || 4).fill(null),
    found: [0, 0, 0, 0],
    moves: 0,
  });
}

export const won = (s) => s.found.every((r) => r === 13);

export function isRun(col, from) {
  if (from < 0 || from >= col.length) return false;
  for (let i = from; i < col.length - 1; i++) {
    if (isRed(col[i]) === isRed(col[i + 1]) || rankOf(col[i]) !== rankOf(col[i + 1]) + 1) return false;
  }
  return true;
}

export function maxMovable(s, toEmpty) {
  const freeCells = s.cells.filter((c) => c == null).length;
  let emptyCols = s.tableau.filter((c) => !c.length).length;
  if (toEmpty) emptyCols--;
  return (freeCells + 1) << Math.max(emptyCols, 0);
}

export function picked(s, sel) {
  if (sel.t === 'tab') return isRun(s.tableau[sel.col], sel.index) ? s.tableau[sel.col].slice(sel.index) : null;
  if (sel.t === 'cell') return s.cells[sel.i] != null ? [s.cells[sel.i]] : null;
  return null;
}

function remove(n, sel) {
  if (sel.t === 'tab') n.tableau[sel.col] = n.tableau[sel.col].slice(0, sel.index);
  else n.cells[sel.i] = null;
}

export function toTableau(s, sel, col) {
  if (sel.t === 'tab' && sel.col === col) return null;
  const cards = picked(s, sel);
  if (!cards) return null;
  const target = s.tableau[col];
  if (cards.length > maxMovable(s, !target.length)) return null;
  if (target.length) {
    const top = target[target.length - 1];
    if (isRed(top) === isRed(cards[0]) || rankOf(top) !== rankOf(cards[0]) + 1) return null;
  }
  const n = clone(s);
  remove(n, sel);
  n.tableau[col].push(...cards);
  n.moves++;
  return autoplay(n);
}

export function toCell(s, sel, cell) {
  const cards = picked(s, sel);
  if (!cards || cards.length !== 1 || sel.t === 'cell') return null;
  const idx = cell ?? s.cells.findIndex((c) => c == null);
  if (idx < 0 || s.cells[idx] != null) return null;
  const n = clone(s);
  remove(n, sel);
  n.cells[idx] = cards[0];
  n.moves++;
  return autoplay(n);
}

export function toFoundation(s, sel) {
  const cards = picked(s, sel);
  if (!cards || cards.length !== 1) return null;
  const c = cards[0];
  const si = suitIndex(c);
  if (s.found[si] !== rankOf(c) - 1) return null;
  const n = clone(s);
  remove(n, sel);
  n.found[si] = rankOf(c);
  n.moves++;
  return autoplay(n);
}

export function autoMove(s, sel) {
  const f = toFoundation(s, sel);
  if (f) return f;
  const nonEmpty = [...Array(8).keys()].filter((i) => s.tableau[i].length);
  const empty = [...Array(8).keys()].filter((i) => !s.tableau[i].length);
  for (const c of [...nonEmpty, ...empty]) {
    const t = toTableau(s, sel, c);
    if (t) return t;
  }
  return toCell(s, sel);
}

/** Moves cards to the foundation while it can never hurt (both opposite colours are high enough). */
export function autoplay(s0) {
  const s = clone(s0);
  const safe = (c) => {
    if (s.found[suitIndex(c)] !== rankOf(c) - 1) return false;
    if (rankOf(c) <= 2) return true;
    return SUITS.every((su, i) => isRed(su + '1') === isRed(c) || s.found[i] >= rankOf(c) - 1);
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const col of s.tableau) {
      const c = col[col.length - 1];
      if (c && safe(c)) { col.pop(); s.found[suitIndex(c)] = rankOf(c); changed = true; }
    }
    s.cells.forEach((c, i) => {
      if (c != null && safe(c)) { s.cells[i] = null; s.found[suitIndex(c)] = rankOf(c); changed = true; }
    });
  }
  return s;
}

export function hasMoves(s) {
  if (s.cells.some((c) => c == null) && s.tableau.some((c) => c.length)) return true;
  const sources = [
    ...s.tableau.map((c, i) => (c.length ? { t: 'tab', col: i, index: c.length - 1 } : null)).filter(Boolean),
    ...s.cells.map((c, i) => (c != null ? { t: 'cell', i } : null)).filter(Boolean),
  ];
  return sources.some((sel) => toFoundation(s, sel) || [...Array(8).keys()].some((c) => toTableau(s, sel, c)));
}

/** A move for the hint button: { from, to: 'found' | column | 'cell' } or null. */
export function hint(s) {
  const sources = [
    ...s.cells.map((c, i) => (c != null ? { t: 'cell', i } : null)).filter(Boolean),
    ...s.tableau.flatMap((col, i) => col.map((_, k) => ({ t: 'tab', col: i, index: k })).filter((sel) => isRun(col, sel.index))),
  ];
  for (const sel of sources) if (toFoundation(s, sel)) return { from: sel, to: 'found' };
  for (const sel of sources) {
    for (let c = 0; c < 8; c++) {
      if (!s.tableau[c].length) continue;
      if (toTableau(s, sel, c)) return { from: sel, to: c };
    }
  }
  for (const sel of sources) {
    if (sel.t === 'tab' && sel.index > 0) for (let c = 0; c < 8; c++) if (!s.tableau[c].length && toTableau(s, sel, c)) return { from: sel, to: c };
  }
  const last = s.tableau.findIndex((c) => c.length);
  if (last >= 0 && s.cells.some((c) => c == null)) return { from: { t: 'tab', col: last, index: s.tableau[last].length - 1 }, to: 'cell' };
  return null;
}

export function validate(o, puzzle) {
  if (!o || !Array.isArray(o.tableau) || o.tableau.length !== 8) throw new Error('bad tableau');
  if (!Array.isArray(o.cells) || o.cells.length < 1 || o.cells.length > 4) throw new Error('bad cells');
  if (puzzle && o.cells.length !== (puzzle.freeCells || 4)) throw new Error('cell count differs');
  if (!Array.isArray(o.found) || o.found.length !== 4 || !o.found.every((r) => isInt(r, 0, 13))) throw new Error('bad foundation');
  if (!isInt(o.moves, 0, 1e6)) throw new Error('bad counters');
  const all = [...o.tableau.flat(), ...o.cells.filter((c) => c != null), ...foundationCards(o.found)];
  assertSameCards(all, puzzle ? puzzle.tableau.flat() : all);
  return o;
}
