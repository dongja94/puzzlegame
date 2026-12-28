// TriPeaks rules (port of TriPeaksRules in the Android app).
// state: { tableau: [28 codes|null], stock: [top = last], waste: [top = last], wrap, streak, bestStreak, moves }
import { clone, rankOf, isCard, isInt } from './cards-rules-common.js';

/** Which two cards cover each slot (rows: 0-2 peaks, 3-8, 9-17, 18-27 bottom). */
export const COVER = (() => {
  const c = [];
  for (let p = 0; p < 3; p++) c.push([3 + 2 * p, 4 + 2 * p]);
  for (let j = 0; j < 6; j++) { const p = Math.floor(j / 2); c.push([9 + j + p, 10 + j + p]); }
  for (let k = 0; k < 9; k++) c.push([18 + k, 19 + k]);
  for (let m = 0; m < 10; m++) c.push([]);
  return c;
})();

/** Position of each slot: x in card widths, row index. */
export function position(i) {
  if (i < 3) return [3 * i + 1.5, 0];
  if (i < 9) { const j = i - 3; return [j + Math.floor(j / 2) + 1, 1]; }
  if (i < 18) return [i - 9 + 0.5, 2];
  return [i - 18, 3];
}

export function fromPuzzle(p) {
  const stock = p.stock.slice();
  const first = stock.pop();
  return { tableau: p.tableau.slice(), stock, waste: [first], wrap: !!p.wrap, streak: 0, bestStreak: 0, moves: 0 };
}

export const won = (s) => s.tableau.every((c) => c == null);
export const isOpen = (s, i) => s.tableau[i] != null && COVER[i].every((k) => s.tableau[k] == null);

export function fits(s, card) {
  const top = s.waste[s.waste.length - 1];
  if (!top) return false;
  const d = Math.abs(rankOf(card) - rankOf(top));
  return d === 1 || (s.wrap && d === 12);
}

export function play(s, i) {
  const card = s.tableau[i];
  if (card == null || !isOpen(s, i) || !fits(s, card)) return null;
  const n = clone(s);
  n.tableau[i] = null;
  n.waste.push(card);
  n.streak++;
  n.bestStreak = Math.max(n.bestStreak, n.streak);
  n.moves++;
  return n;
}

export function draw(s) {
  if (!s.stock.length) return null;
  const n = clone(s);
  n.waste.push(n.stock.pop());
  n.streak = 0;
  n.moves++;
  return n;
}

export function playable(s) {
  const out = [];
  for (let i = 0; i < 28; i++) if (isOpen(s, i) && fits(s, s.tableau[i])) out.push(i);
  return out;
}

export const stuck = (s) => !won(s) && !s.stock.length && !playable(s).length;

export function validate(o, puzzle) {
  if (!o || !Array.isArray(o.tableau) || o.tableau.length !== 28) throw new Error('bad tableau');
  if (!o.tableau.every((c) => c == null || isCard(c))) throw new Error('bad card');
  if (!Array.isArray(o.stock) || !Array.isArray(o.waste) || !o.waste.length) throw new Error('bad piles');
  if (typeof o.wrap !== 'boolean' || !isInt(o.streak, 0, 99) || !isInt(o.bestStreak, 0, 99) || !isInt(o.moves, 0, 1e6)) throw new Error('bad counters');
  if (puzzle) {
    o.tableau.forEach((c, i) => { if (c != null && c !== puzzle.tableau[i]) throw new Error('tableau differs'); });
    const deck = [...puzzle.tableau, ...puzzle.stock];
    const all = [...o.tableau.filter((c) => c != null), ...o.stock, ...o.waste];
    if (all.length !== 52 || new Set(all).size !== 52 || !all.every((c) => deck.includes(c))) throw new Error('card set differs');
  }
  return o;
}
