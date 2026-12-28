// Spider rules (port of SpiderRules in the Android app).
// state: { tableau: [[{c, up}]] (10 columns), stock: [codes, top = last], completed: [suit letters], moves }
import { clone, rankOf, suitOf, assertSameCards, isInt, SUITS } from './cards-rules-common.js';

export function fromPuzzle(p) {
  return {
    tableau: p.tableau.map((col) => col.map((c, i) => ({ c, up: i === col.length - 1 }))),
    stock: p.stock.slice(),
    completed: [],
    moves: 0,
  };
}

export const won = (s) => s.completed.length === 8;

/** A run can be picked up when it is face up, same suit and descending. */
export function isRun(col, from) {
  if (from < 0 || from >= col.length || !col[from].up) return false;
  for (let i = from; i < col.length - 1; i++) {
    const a = col[i].c, b = col[i + 1].c;
    if (!col[i + 1].up || suitOf(a) !== suitOf(b) || rankOf(a) !== rankOf(b) + 1) return false;
  }
  return true;
}

/** Removes completed K→A same-suit runs and turns up the new top cards. Mutates n. */
function normalize(n) {
  n.tableau = n.tableau.map((col) => {
    let c = col;
    if (c.length >= 13) {
      const tail = c.slice(-13);
      const suit = suitOf(tail[0].c);
      if (tail.every((x, i) => x.up && suitOf(x.c) === suit && rankOf(x.c) === 13 - i)) {
        c = c.slice(0, -13);
        n.completed.push(suit);
      }
    }
    if (c.length && !c[c.length - 1].up) c[c.length - 1] = { ...c[c.length - 1], up: true };
    return c;
  });
}

export function move(s, from, index, to) {
  if (from === to || !isRun(s.tableau[from], index)) return null;
  const run = s.tableau[from].slice(index);
  const target = s.tableau[to];
  if (target.length && rankOf(target[target.length - 1].c) !== rankOf(run[0].c) + 1) return null;
  const n = clone(s);
  n.tableau[from] = n.tableau[from].slice(0, index);
  n.tableau[to].push(...run);
  normalize(n);
  n.moves++;
  return n;
}

export function autoMove(s, from, index) {
  if (!isRun(s.tableau[from], index)) return null;
  const card = s.tableau[from][index].c;
  const targets = [...Array(10).keys()].filter((i) => i !== from);
  const topOf = (i) => s.tableau[i][s.tableau[i].length - 1]?.c;
  const sameSuit = targets.filter((i) => topOf(i) && rankOf(topOf(i)) === rankOf(card) + 1 && suitOf(topOf(i)) === suitOf(card));
  const anySuit = targets.filter((i) => topOf(i) && rankOf(topOf(i)) === rankOf(card) + 1);
  const empty = index > 0 ? targets.filter((i) => !s.tableau[i].length) : [];
  for (const t of [...sameSuit, ...anySuit, ...empty]) {
    const m = move(s, from, index, t);
    if (m) return m;
  }
  return null;
}

export const canDeal = (s) => s.stock.length > 0 && s.tableau.every((c) => c.length > 0);

export function deal(s) {
  if (!canDeal(s)) return null;
  const n = clone(s);
  const k = Math.min(10, n.stock.length);
  const drawn = n.stock.splice(n.stock.length - k, k).reverse();
  for (let i = 0; i < k; i++) n.tableau[i].push({ c: drawn[i], up: true });
  normalize(n);
  n.moves++;
  return n;
}

/** A useful move for the hint button: { from, index, to } or null. */
export function hint(s) {
  let best = null, bestScore = -1;
  for (let f = 0; f < 10; f++) {
    const col = s.tableau[f];
    for (let i = 0; i < col.length; i++) {
      if (!isRun(col, i)) continue;
      const card = col[i].c;
      for (let t = 0; t < 10; t++) {
        if (t === f) continue;
        const top = s.tableau[t][s.tableau[t].length - 1];
        if (!top || rankOf(top.c) !== rankOf(card) + 1) continue;
        const below = col[i - 1];
        const alreadyPlaced = below && below.up && rankOf(below.c) === rankOf(card) + 1 && suitOf(below.c) === suitOf(card);
        if (alreadyPlaced) continue;
        const score = (suitOf(top.c) === suitOf(card) ? 2 : 0) + (below && !below.up ? 3 : 0) + (i === 0 ? 1 : 0);
        if (score > bestScore) { bestScore = score; best = { from: f, index: i, to: t }; }
      }
      break; // only the longest run start in each column matters
    }
  }
  return best;
}

export function validate(o, puzzle) {
  if (!o || !Array.isArray(o.tableau) || o.tableau.length !== 10) throw new Error('bad tableau');
  for (const col of o.tableau) for (const x of col) if (!x || typeof x.up !== 'boolean') throw new Error('bad card');
  if (!Array.isArray(o.stock) || !Array.isArray(o.completed) || !o.completed.every((x) => SUITS.includes(x))) throw new Error('bad piles');
  if (!isInt(o.moves, 0, 1e6)) throw new Error('bad counters');
  const done = o.completed.flatMap((su) => Array.from({ length: 13 }, (_, i) => su + (i + 1)));
  const all = [...o.tableau.flat().map((x) => x.c), ...o.stock, ...done];
  assertSameCards(all, puzzle ? [...puzzle.tableau.flat(), ...puzzle.stock] : all);
  return o;
}
