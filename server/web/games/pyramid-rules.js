// Pyramid rules (port of PyramidRules in the Android app).
// state: { pyramid: [28 codes|null] row-major, stock: [top = last], waste: [top = last], maxPasses (0 = unlimited), pass, moves }
// a reference is a pyramid index 0..27 or WASTE (-1)
import { clone, rankOf, assertSameCards, isCard, isInt } from './cards-rules-common.js';

export const WASTE = -1;

export function rowOf(i) {
  let r = 0;
  while (((r + 1) * (r + 2)) / 2 <= i) r++;
  return r;
}

export function children(i) {
  const r = rowOf(i);
  if (r === 6) return [];
  const c = i - (r * (r + 1)) / 2;
  const base = ((r + 1) * (r + 2)) / 2;
  return [base + c, base + c + 1];
}

export function fromPuzzle(p) {
  return { pyramid: p.pyramid.slice(), stock: p.stock.slice(), waste: [], maxPasses: p.maxPasses || 0, pass: 0, moves: 0 };
}

export const won = (s) => s.pyramid.every((c) => c == null);
export const isOpen = (s, i) => s.pyramid[i] != null && children(i).every((k) => s.pyramid[k] == null);
export const cardAt = (s, ref) => (ref === WASTE ? s.waste[s.waste.length - 1] ?? null : s.pyramid[ref]);
export const usable = (s, ref) => cardAt(s, ref) != null && (ref === WASTE || isOpen(s, ref));

export function available(s) {
  const av = [];
  for (let i = 0; i < 28; i++) if (isOpen(s, i)) av.push(i);
  if (s.waste.length) av.push(WASTE);
  return av;
}

/** Removes a king (one ref) or a pair summing to 13; null if not allowed. */
export function remove(s, refs) {
  if (!refs.every((r) => usable(s, r)) || new Set(refs).size !== refs.length) return null;
  const sum = refs.reduce((t, r) => t + rankOf(cardAt(s, r)), 0);
  if (sum !== 13 || refs.length > 2) return null;
  const n = clone(s);
  for (const r of refs) {
    if (r === WASTE) n.waste.pop(); else n.pyramid[r] = null;
  }
  n.moves++;
  return n;
}

export const canRedeal = (s) => !s.stock.length && s.waste.length > 0 && (s.maxPasses === 0 || s.pass + 1 < s.maxPasses);

export function draw(s) {
  if (s.stock.length) {
    const n = clone(s);
    n.waste.push(n.stock.pop());
    n.moves++;
    return n;
  }
  if (canRedeal(s)) {
    const n = clone(s);
    n.stock = n.waste.reverse();
    n.waste = [];
    n.pass++;
    n.moves++;
    return n;
  }
  return null;
}

/** A removable group (king or pair) if any exists. */
export function findMove(s) {
  const av = available(s);
  const k = av.find((r) => rankOf(cardAt(s, r)) === 13);
  if (k !== undefined) return [k];
  for (let a = 0; a < av.length; a++) {
    for (let b = a + 1; b < av.length; b++) {
      if (rankOf(cardAt(s, av[a])) + rankOf(cardAt(s, av[b])) === 13) return [av[a], av[b]];
    }
  }
  return null;
}

export const stuck = (s) => !won(s) && !findMove(s) && !draw(s);

export function validate(o, puzzle) {
  if (!o || !Array.isArray(o.pyramid) || o.pyramid.length !== 28) throw new Error('bad pyramid');
  if (!o.pyramid.every((c) => c == null || isCard(c))) throw new Error('bad card');
  if (!Array.isArray(o.stock) || !Array.isArray(o.waste)) throw new Error('bad piles');
  if (!isInt(o.maxPasses, 0, 99) || !isInt(o.pass, 0, 999) || !isInt(o.moves, 0, 1e6)) throw new Error('bad counters');
  if (puzzle) {
    // every card still in play must come from this deal, each at most once, pyramid cards in their own slot
    const deck = [...puzzle.pyramid, ...puzzle.stock];
    o.pyramid.forEach((c, i) => { if (c != null && c !== puzzle.pyramid[i]) throw new Error('pyramid differs'); });
    const live = [...o.pyramid.filter((c) => c != null), ...o.stock, ...o.waste];
    if (new Set(live).size !== live.length || !live.every((c) => deck.includes(c))) throw new Error('card set differs');
  } else {
    assertSameCards([...o.pyramid.filter((c) => c != null), ...o.stock, ...o.waste], [...o.pyramid.filter((c) => c != null), ...o.stock, ...o.waste]);
  }
  return o;
}
