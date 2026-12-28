// Klondike rules (port of KlondikeRules in the Android app). Pure functions; every move returns a new state or null.
// state: { tableau: [[{c, up}]], stock: [codes, top = last], waste: [top = last], found: [top rank per suit],
//          drawCount, maxPasses (0 = unlimited), pass, moves }
// selection: { t: 'tab', col, index } | { t: 'waste' } | { t: 'found', suit }
import { clone, isRed, rankOf, suitIndex, cardCode, assertSameCards, foundationCards, isInt } from './cards-rules-common.js';

export function fromPuzzle(p) {
  return {
    tableau: p.tableau.map((col) => col.map((c, i) => ({ c, up: i === col.length - 1 }))),
    stock: p.stock.slice(),
    waste: [],
    found: [0, 0, 0, 0],
    drawCount: p.drawCount || 1,
    maxPasses: p.maxPasses || 0,
    pass: 0,
    moves: 0,
  };
}

export const won = (s) => s.found.every((r) => r === 13);
export const canAutoComplete = (s) => !won(s) && !s.stock.length && !s.waste.length && s.tableau.every((col) => col.every((x) => x.up));

export function canStack(card, col) {
  if (!col.length) return rankOf(card) === 13;
  const top = col[col.length - 1];
  return top.up && isRed(top.c) !== isRed(card) && rankOf(top.c) === rankOf(card) + 1;
}

function flipTops(t) {
  for (const col of t) if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
}

export function canDraw(s) {
  if (s.stock.length) return true;
  if (!s.waste.length) return false;
  return !(s.maxPasses !== 0 && s.pass + 1 >= s.maxPasses);
}

export function draw(s) {
  if (!canDraw(s)) return null;
  const n = clone(s);
  if (n.stock.length) {
    const k = Math.min(n.drawCount, n.stock.length);
    const drawn = n.stock.splice(n.stock.length - k, k).reverse();
    n.waste.push(...drawn);
  } else {
    n.stock = n.waste.reverse();
    n.waste = [];
    n.pass++;
  }
  n.moves++;
  return n;
}

/** Cards that the selection represents (bottom → top), or null. */
export function picked(s, sel) {
  if (sel.t === 'tab') {
    const run = s.tableau[sel.col].slice(sel.index);
    return run.length && run.every((x) => x.up) ? run.map((x) => x.c) : null;
  }
  if (sel.t === 'waste') return s.waste.length ? [s.waste[s.waste.length - 1]] : null;
  if (sel.t === 'found') return s.found[sel.suit] > 0 ? [cardCode(sel.suit, s.found[sel.suit])] : null;
  return null;
}

function removeFrom(n, sel) {
  if (sel.t === 'tab') n.tableau[sel.col] = n.tableau[sel.col].slice(0, sel.index);
  else if (sel.t === 'waste') n.waste.pop();
  else if (sel.t === 'found') n.found[sel.suit]--;
}

export function toTableau(s, sel, col) {
  if (sel.t === 'tab' && sel.col === col) return null;
  const cards = picked(s, sel);
  if (!cards || !canStack(cards[0], s.tableau[col])) return null;
  const n = clone(s);
  removeFrom(n, sel);
  n.tableau[col].push(...cards.map((c) => ({ c, up: true })));
  flipTops(n.tableau);
  n.moves++;
  return n;
}

export function toFoundation(s, sel) {
  if (sel.t === 'found') return null;
  const cards = picked(s, sel);
  if (!cards || cards.length !== 1) return null;
  const c = cards[0];
  const si = suitIndex(c);
  if (s.found[si] !== rankOf(c) - 1) return null;
  const n = clone(s);
  removeFrom(n, sel);
  flipTops(n.tableau);
  n.found[si] = rankOf(c);
  n.moves++;
  return n;
}

export function autoMove(s, sel) {
  const f = toFoundation(s, sel);
  if (f) return f;
  const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => (s.tableau[a].length ? 0 : 1) - (s.tableau[b].length ? 0 : 1));
  for (const c of order) {
    const t = toTableau(s, sel, c);
    if (t) return t;
  }
  return null;
}

/** One step of auto-complete: the lowest available tableau card to its foundation. */
export function autoStep(s) {
  let best = -1;
  s.tableau.forEach((col, i) => {
    if (col.length && (best < 0 || rankOf(col[col.length - 1].c) < rankOf(s.tableau[best][s.tableau[best].length - 1].c))) best = i;
  });
  if (best < 0) return null;
  return toFoundation(s, { t: 'tab', col: best, index: s.tableau[best].length - 1 });
}

/** A move the hint button can show: { from: selection, to: 'found' | column index } or { draw: true }. */
export function hint(s) {
  const sources = [];
  if (s.waste.length) sources.push({ t: 'waste' });
  s.tableau.forEach((col, i) => {
    const first = col.findIndex((x) => x.up);
    if (first >= 0) for (let k = col.length - 1; k >= first; k--) sources.push({ t: 'tab', col: i, index: k });
  });
  for (const sel of sources) {
    if ((sel.t === 'waste' || sel.index === s.tableau[sel.col].length - 1) && toFoundation(s, sel)) return { from: sel, to: 'found' };
  }
  for (const sel of sources) {
    for (let c = 0; c < 7; c++) {
      if (!toTableau(s, sel, c)) continue;
      if (sel.t === 'tab') {
        const below = s.tableau[sel.col][sel.index - 1];
        // useful only when it uncovers a card or empties a column for something better (not king → empty)
        if (!below && !s.tableau[c].length) continue;
        if (below && below.up && !s.tableau[c].length) continue;
        if (below && below.up && rankOf(below.c) === rankOf(s.tableau[sel.col][sel.index].c) + 1) continue;
      }
      return { from: sel, to: c };
    }
  }
  return canDraw(s) ? { draw: true } : null;
}

export function validate(o, puzzle) {
  if (!o || !Array.isArray(o.tableau) || o.tableau.length !== 7) throw new Error('bad tableau');
  for (const col of o.tableau) for (const x of col) if (!x || typeof x.up !== 'boolean') throw new Error('bad card');
  if (!Array.isArray(o.stock) || !Array.isArray(o.waste) || !Array.isArray(o.found) || o.found.length !== 4) throw new Error('bad piles');
  if (!o.found.every((r) => isInt(r, 0, 13))) throw new Error('bad foundation');
  if (!isInt(o.drawCount, 1, 3) || !isInt(o.maxPasses, 0, 99) || !isInt(o.pass, 0, 999) || !isInt(o.moves, 0, 1e6)) throw new Error('bad counters');
  const all = [...o.tableau.flat().map((x) => x.c), ...o.stock, ...o.waste, ...foundationCards(o.found)];
  assertSameCards(all, puzzle ? [...puzzle.tableau.flat(), ...puzzle.stock] : all);
  return o;
}
