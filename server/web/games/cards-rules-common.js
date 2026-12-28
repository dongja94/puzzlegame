// Card model shared by the card-game rules (pure: no DOM). Card codes come from the server: "S1" .. "C13".
export const SUITS = ['S', 'H', 'D', 'C']; // index = foundation slot (same order as the Android app)
export const suitOf = (c) => c[0];
export const suitIndex = (c) => SUITS.indexOf(c[0]);
export const rankOf = (c) => parseInt(c.slice(1), 10);
export const isRed = (c) => c[0] === 'H' || c[0] === 'D';
export const cardCode = (suitIdx, rank) => SUITS[suitIdx] + rank;
export const isCard = (c) => typeof c === 'string' && /^[SHDC](?:[1-9]|1[0-3])$/.test(c);

/** Deep copy of a JSON-like state. */
export const clone = (s) => JSON.parse(JSON.stringify(s));

/** Throws unless `cards` (codes) is exactly `deck` as a multiset. Used to validate saved states. */
export function assertSameCards(cards, deck) {
  if (!cards.every(isCard)) throw new Error('bad card');
  const count = (arr) => arr.reduce((m, c) => m.set(c, (m.get(c) || 0) + 1), new Map());
  const a = count(cards), b = count(deck);
  if (a.size !== b.size) throw new Error('card set differs');
  for (const [k, v] of b) if (a.get(k) !== v) throw new Error('card set differs');
}

/** All the cards represented by a foundation array (top rank per suit). */
export function foundationCards(found) {
  const out = [];
  found.forEach((top, i) => { for (let r = 1; r <= top; r++) out.push(cardCode(i, r)); });
  return out;
}

export const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
