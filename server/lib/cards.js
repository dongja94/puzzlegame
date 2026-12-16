'use strict';

const { createRng } = require('./rng');

// Card code: suit letter + rank, e.g. "S1" (ace of spades) .. "C13" (king of clubs)
const SUITS = ['S', 'H', 'D', 'C'];
const suitOf = (c) => c[0];
const rankOf = (c) => parseInt(c.slice(1), 10);
const isRed = (c) => c[0] === 'H' || c[0] === 'D';

function newDeck(suits = SUITS) {
  const d = [];
  for (const s of suits) for (let r = 1; r <= 13; r++) d.push(s + r);
  return d;
}

// ============================================================================
// Klondike
// ============================================================================
function dealKlondike(deck) {
  const tableau = [];
  let k = 0;
  for (let i = 0; i < 7; i++) tableau.push(deck.slice(k, (k += i + 1)));
  return { tableau, stock: deck.slice(k) };
}

// Simple greedy auto-player (draw 1, unlimited passes). Used to find "easy" deals.
function klondikeGreedyWins(deal) {
  const tab = deal.tableau.map((col) => col.map((c, i) => ({ c, up: i === col.length - 1 })));
  let stock = deal.stock.slice();
  let waste = [];
  const found = { S: 0, H: 0, D: 0, C: 0 };
  let idle = 0; // stock cycles without progress
  const flip = () => tab.forEach((col) => col.length && (col[col.length - 1].up = true));
  const fits = (card, col) => {
    if (!col.length) return rankOf(card) === 13;
    const top = col[col.length - 1];
    return top.up && isRed(top.c) !== isRed(card) && rankOf(top.c) === rankOf(card) + 1;
  };
  for (let step = 0; step < 5000; step++) {
    let moved = false;
    // 1. foundation moves
    for (const col of tab) {
      if (col.length) {
        const c = col[col.length - 1].c;
        if (found[suitOf(c)] === rankOf(c) - 1) {
          found[suitOf(c)]++;
          col.pop();
          flip();
          moved = true;
        }
      }
    }
    if (waste.length) {
      const c = waste[waste.length - 1];
      if (found[suitOf(c)] === rankOf(c) - 1) {
        found[suitOf(c)]++;
        waste.pop();
        moved = true;
      }
    }
    if (Object.values(found).every((v) => v === 13)) return true;
    if (moved) {
      idle = 0;
      continue;
    }
    // 2. tableau runs that uncover a face-down card (or a king run into an empty column)
    for (let i = 0; i < 7 && !moved; i++) {
      const col = tab[i];
      const first = col.findIndex((x) => x.up);
      if (first < 0) continue;
      const card = col[first].c;
      for (let j = 0; j < 7 && !moved; j++) {
        if (i === j) continue;
        if (!tab[j].length && (first === 0 || rankOf(card) !== 13)) continue;
        if (fits(card, tab[j])) {
          tab[j].push(...col.splice(first));
          flip();
          moved = true;
        }
      }
    }
    // 3. waste to tableau
    if (!moved && waste.length) {
      const c = waste[waste.length - 1];
      for (let j = 0; j < 7 && !moved; j++) {
        if (fits(c, tab[j])) {
          tab[j].push({ c, up: true });
          waste.pop();
          moved = true;
        }
      }
    }
    if (moved) {
      idle = 0;
      continue;
    }
    // 4. draw
    if (stock.length) {
      waste.push(stock.pop());
    } else {
      if (!waste.length || ++idle > 1) return false;
      stock = waste.reverse();
      waste = [];
    }
  }
  return false;
}

function klondike(level, seed) {
  const rng = createRng(seed);
  let deal;
  let verified = false;
  if (level === 'easy') {
    for (let i = 0; i < 3000; i++) {
      deal = dealKlondike(rng.shuffle(newDeck()));
      if (klondikeGreedyWins(deal)) {
        verified = true;
        break;
      }
    }
  } else {
    deal = dealKlondike(rng.shuffle(newDeck()));
  }
  return {
    game: 'klondike',
    level,
    seed,
    drawCount: level === 'hard' ? 3 : 1,
    maxPasses: 0, // 0 = unlimited
    verified,
    ...deal,
  };
}

// ============================================================================
// Spider (difficulty = number of suits)
// ============================================================================
function spider(level, seed) {
  const rng = createRng(seed);
  const suits = level === 'easy' ? 1 : level === 'medium' ? 2 : 4;
  const base = suits === 1 ? ['S'] : suits === 2 ? ['S', 'H'] : SUITS;
  let deck = [];
  while (deck.length < 104) deck = deck.concat(newDeck(base));
  rng.shuffle(deck);
  const tableau = [];
  let k = 0;
  for (let i = 0; i < 10; i++) tableau.push(deck.slice(k, (k += i < 4 ? 6 : 5)));
  return { game: 'spider', level, seed, suits, tableau, stock: deck.slice(k) };
}

// ============================================================================
// FreeCell (difficulty = number of free cells, deal verified solvable)
// ============================================================================
class MinHeap {
  constructor() {
    this.a = [];
  }
  push(p, v) {
    const a = this.a;
    a.push({ p, v });
    let i = a.length - 1;
    while (i > 0) {
      const q = (i - 1) >> 1;
      if (a[q].p <= a[i].p) break;
      [a[q], a[i]] = [a[i], a[q]];
      i = q;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].p < a[m].p) m = l;
        if (r < a.length && a[r].p < a[m].p) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.v;
  }
  get size() {
    return this.a.length;
  }
}

function freecellSolvable(tableau, cellCount, nodeLimit = 150000) {
  const SI = { S: 0, H: 1, D: 2, C: 3 };
  const enc = (c) => SI[suitOf(c)] * 13 + rankOf(c) - 1; // 0..51
  const R = (x) => (x % 13) + 1;
  const S = (x) => Math.floor(x / 13);
  const RED = (x) => S(x) === 1 || S(x) === 2;

  const start = { t: tableau.map((col) => col.map(enc)), c: [], f: [0, 0, 0, 0] };
  const key = (st) =>
    st.t.map((col) => col.join('.')).sort().join('|') + '#' + st.c.slice().sort((a, b) => a - b).join('.') + '#' + st.f.join('.');
  const h = (st) => {
    let v = (52 - st.f.reduce((a, b) => a + b, 0)) * 3 + st.c.length;
    for (const col of st.t) {
      // cards sitting above a lower card of the same suit or out of sequence
      let minR = 99;
      for (const x of col) {
        if (R(x) > minR) v += 1;
        minR = Math.min(minR, R(x));
      }
    }
    return v;
  };
  // auto-play safe foundation moves
  const autoplay = (st) => {
    let moved = true;
    while (moved) {
      moved = false;
      const safe = (x) => {
        const r = R(x);
        if (st.f[S(x)] !== r - 1) return false;
        if (r <= 2) return true;
        const opp = RED(x) ? [0, 3] : [1, 2];
        return opp.every((s) => st.f[s] >= r - 1);
      };
      for (const col of st.t) {
        if (col.length && safe(col[col.length - 1])) {
          st.f[S(col[col.length - 1])]++;
          col.pop();
          moved = true;
        }
      }
      for (let i = st.c.length - 1; i >= 0; i--) {
        if (safe(st.c[i])) {
          st.f[S(st.c[i])]++;
          st.c.splice(i, 1);
          moved = true;
        }
      }
    }
    return st;
  };
  const clone = (st) => ({ t: st.t.map((c) => c.slice()), c: st.c.slice(), f: st.f.slice() });

  const heap = new MinHeap();
  const seen = new Set();
  const s0 = autoplay(clone(start));
  heap.push(h(s0), { st: s0, g: 0 });
  seen.add(key(s0));
  let nodes = 0;
  while (heap.size && nodes < nodeLimit) {
    const { st, g } = heap.pop();
    nodes++;
    if (st.f.every((v) => v === 13)) return { solved: true, nodes };
    const children = [];
    const canStack = (x, col) => {
      if (!col.length) return true;
      const top = col[col.length - 1];
      return R(top) === R(x) + 1 && RED(top) !== RED(x);
    };
    // tableau -> foundation / tableau / cell
    for (let i = 0; i < 8; i++) {
      const col = st.t[i];
      if (!col.length) continue;
      const x = col[col.length - 1];
      if (st.f[S(x)] === R(x) - 1) {
        const n = clone(st);
        n.t[i].pop();
        n.f[S(x)]++;
        children.push(n);
      }
      let emptyDone = false;
      for (let j = 0; j < 8; j++) {
        if (i === j) continue;
        if (!st.t[j].length) {
          if (emptyDone || col.length === 1) continue;
          emptyDone = true;
        }
        if (canStack(x, st.t[j])) {
          const n = clone(st);
          n.t[j].push(n.t[i].pop());
          children.push(n);
        }
      }
      if (st.c.length < cellCount) {
        const n = clone(st);
        n.c.push(n.t[i].pop());
        children.push(n);
      }
    }
    // cell -> foundation / tableau
    for (let ci = 0; ci < st.c.length; ci++) {
      const x = st.c[ci];
      if (st.f[S(x)] === R(x) - 1) {
        const n = clone(st);
        n.c.splice(ci, 1);
        n.f[S(x)]++;
        children.push(n);
      }
      let emptyDone = false;
      for (let j = 0; j < 8; j++) {
        if (!st.t[j].length) {
          if (emptyDone) continue;
          emptyDone = true;
        }
        if (canStack(x, st.t[j])) {
          const n = clone(st);
          n.c.splice(ci, 1);
          n.t[j].push(x);
          children.push(n);
        }
      }
    }
    for (const ch of children) {
      autoplay(ch);
      const k = key(ch);
      if (seen.has(k)) continue;
      seen.add(k);
      heap.push(h(ch) + (g + 1) * 0.5, { st: ch, g: g + 1 });
    }
  }
  return { solved: false, nodes };
}

function freecell(level, seed) {
  const rng = createRng(seed);
  const cells = level === 'easy' ? 4 : level === 'medium' ? 3 : 2;
  let tableau;
  let verified = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    const deck = rng.shuffle(newDeck());
    tableau = [];
    let k = 0;
    for (let i = 0; i < 8; i++) tableau.push(deck.slice(k, (k += i < 4 ? 7 : 6)));
    if (freecellSolvable(tableau, cells).solved) {
      verified = true;
      break;
    }
  }
  return { game: 'freecell', level, seed, freeCells: cells, verified, tableau };
}

// ============================================================================
// Pyramid (pairs summing to 13). Difficulty = passes through the stock.
// ============================================================================
const pyrChildren = (i) => {
  // row r, col c → (r+1,c), (r+1,c+1)
  let r = 0;
  while (((r + 1) * (r + 2)) / 2 <= i) r++;
  const c = i - (r * (r + 1)) / 2;
  if (r === 6) return [];
  const base = ((r + 1) * (r + 2)) / 2;
  return [base + c, base + c + 1];
};
const PYR_CHILDREN = [...Array(28).keys()].map(pyrChildren);

function pyramidSolvable(pyr, stock, maxPasses, nodeLimit = 400000) {
  const pr = pyr.map(rankOf);
  const sr = stock.map(rankOf); // stock top = last element; we draw from the end
  const N = sr.length;
  const memo = new Set();
  let nodes = 0;
  // drawn: stock cards are drawn in order N-1 ... 0. `pos` = how many drawn this pass.
  const dfs = (pm, sm, pos, pass) => {
    if (pm === 0x0fffffff) return true;
    if (++nodes > nodeLimit) return false;
    const k = pm + ':' + sm + ':' + pos + ':' + pass;
    if (memo.has(k)) return false;
    memo.add(k);
    const open = [];
    for (let i = 0; i < 28; i++) {
      if (pm & (1 << i)) continue;
      const ch = PYR_CHILDREN[i];
      if (ch.every((c) => pm & (1 << c))) open.push(i);
    }
    // waste top: last drawn, not removed
    let wt = -1;
    for (let d = pos - 1; d >= 0; d--) {
      const idx = N - 1 - d;
      if (!(sm & (1 << idx))) {
        wt = idx;
        break;
      }
    }
    // kings
    for (const i of open) if (pr[i] === 13 && dfs(pm | (1 << i), sm, pos, pass)) return true;
    if (wt >= 0 && sr[wt] === 13 && dfs(pm, sm | (1 << wt), pos, pass)) return true;
    // pairs
    for (let a = 0; a < open.length; a++) {
      for (let b = a + 1; b < open.length; b++) {
        if (pr[open[a]] + pr[open[b]] === 13 && dfs(pm | (1 << open[a]) | (1 << open[b]), sm, pos, pass)) return true;
      }
      if (wt >= 0 && pr[open[a]] + sr[wt] === 13 && dfs(pm | (1 << open[a]), sm | (1 << wt), pos, pass)) return true;
    }
    // draw next non-removed stock card
    let np = pos;
    while (np < N && sm & (1 << (N - 1 - np))) np++;
    if (np < N) return dfs(pm, sm, np + 1, pass);
    if (pass + 1 < maxPasses) return dfs(pm, sm, 0, pass + 1);
    return false;
  };
  return dfs(0, 0, 0, 0);
}

function pyramid(level, seed) {
  const rng = createRng(seed);
  const maxPasses = level === 'easy' ? 0 : level === 'medium' ? 3 : 2;
  const verifyPasses = maxPasses === 0 ? 3 : maxPasses;
  let deck;
  let verified = false;
  for (let attempt = 0; attempt < 400; attempt++) {
    deck = rng.shuffle(newDeck());
    if (pyramidSolvable(deck.slice(0, 28), deck.slice(28), verifyPasses)) {
      verified = true;
      break;
    }
  }
  return { game: 'pyramid', level, seed, maxPasses, verified, pyramid: deck.slice(0, 28), stock: deck.slice(28) };
}

// ============================================================================
// TriPeaks (play cards one higher/lower than the waste card)
// ============================================================================
// rows: 0-2 peaks, 3-8, 9-17, 18-27 (bottom, face up)
const TRI_COVER = [];
for (let p = 0; p < 3; p++) TRI_COVER[p] = [3 + 2 * p, 4 + 2 * p];
for (let j = 0; j < 6; j++) {
  const p = Math.floor(j / 2);
  TRI_COVER[3 + j] = [9 + j + p, 10 + j + p];
}
for (let k = 0; k < 9; k++) TRI_COVER[9 + k] = [18 + k, 19 + k];
for (let m = 18; m < 28; m++) TRI_COVER[m] = [];

function tripeaksSearch(tab, stock, wrap, nodeLimit = 300000) {
  const tr = tab.map(rankOf);
  const sr = stock.map(rankOf); // draw from end
  const N = sr.length;
  const memo = new Set();
  let nodes = 0;
  const adj = (a, b) => Math.abs(a - b) === 1 || (wrap && Math.abs(a - b) === 12);
  const dfs = (mask, pos, top) => {
    if (mask === 0x0fffffff) return true;
    if (++nodes > nodeLimit) return false;
    const k = mask + ':' + pos + ':' + top;
    if (memo.has(k)) return false;
    memo.add(k);
    for (let i = 0; i < 28; i++) {
      if (mask & (1 << i)) continue;
      if (!TRI_COVER[i].every((c) => mask & (1 << c))) continue;
      if (adj(tr[i], top) && dfs(mask | (1 << i), pos, tr[i])) return true;
    }
    if (pos < N) return dfs(mask, pos + 1, sr[N - 1 - pos]);
    return false;
  };
  const first = sr[N - 1];
  return dfs(0, 1, first);
}

// Greedy player: always plays the first playable card, otherwise draws.
function tripeaksGreedy(tab, stock, wrap) {
  const tr = tab.map(rankOf);
  const sr = stock.map(rankOf);
  let mask = 0;
  let pos = 1;
  let top = sr[sr.length - 1];
  const adj = (a, b) => Math.abs(a - b) === 1 || (wrap && Math.abs(a - b) === 12);
  for (;;) {
    if (mask === 0x0fffffff) return true;
    let played = false;
    for (let i = 27; i >= 0; i--) {
      if (mask & (1 << i)) continue;
      if (!TRI_COVER[i].every((c) => mask & (1 << c))) continue;
      if (adj(tr[i], top)) {
        mask |= 1 << i;
        top = tr[i];
        played = true;
        break;
      }
    }
    if (played) continue;
    if (pos >= sr.length) return false;
    top = sr[sr.length - 1 - pos];
    pos++;
  }
}

function tripeaks(level, seed) {
  const rng = createRng(seed);
  const wrap = level === 'easy';
  let deck;
  let verified = false;
  for (let attempt = 0; attempt < 500; attempt++) {
    deck = rng.shuffle(newDeck());
    const tab = deck.slice(0, 28);
    const stock = deck.slice(28);
    if (!tripeaksSearch(tab, stock, wrap)) continue;
    if (level === 'hard' && tripeaksGreedy(tab, stock, wrap) && attempt < 400) continue;
    verified = true;
    break;
  }
  return { game: 'tripeaks', level, seed, wrap, verified, tableau: deck.slice(0, 28), stock: deck.slice(28) };
}

const GAMES = { klondike, spider, freecell, pyramid, tripeaks };

module.exports = { GAMES, freecellSolvable, pyramidSolvable, tripeaksSearch, klondikeGreedyWins, TRI_COVER, PYR_CHILDREN };
