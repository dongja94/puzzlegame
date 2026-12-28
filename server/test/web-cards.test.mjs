// Rules of the web card games (server/web/games/*-rules.js), checked with deals from the real generators.
// Run: node --test server/test/web-cards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as K from '../web/games/klondike-rules.js';
import * as S from '../web/games/spider-rules.js';
import * as F from '../web/games/freecell-rules.js';
import * as P from '../web/games/pyramid-rules.js';
import * as T from '../web/games/tripeaks-rules.js';

const require = createRequire(import.meta.url);
const { GAMES } = require('../lib/cards.js');

const roundTrip = (s) => JSON.parse(JSON.stringify(s));
// tiny deterministic RNG for random play-throughs
const rng = (seed) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);

test('klondike: deal, draw, legal and illegal moves, save round trip', () => {
  const p = GAMES.klondike('hard', 7);
  const s = K.fromPuzzle(p);
  assert.equal(s.tableau.length, 7);
  assert.deepEqual(s.tableau.map((c) => c.length), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(s.tableau.every((col) => col.every((x, i) => x.up === (i === col.length - 1))));
  assert.equal(s.stock.length, 24);
  const d = K.draw(s);
  assert.equal(d.waste.length, 3, 'hard draws three');
  assert.equal(d.stock.length, 21);
  assert.equal(s.stock.length, 24, 'moves never mutate the old state');
  // a face-down card can never be picked
  assert.equal(K.picked(s, { t: 'tab', col: 6, index: 0 }), null);
  // a 5 cannot go on an empty column, only a king can
  assert.equal(K.canStack('S5', []), false);
  assert.equal(K.canStack('S13', []), true);
  assert.equal(K.canStack('H6', [{ c: 'S7', up: true }]), true);
  assert.equal(K.canStack('C6', [{ c: 'S7', up: true }]), false);
  assert.deepEqual(K.validate(roundTrip(d), p), d);
  assert.throws(() => K.validate({ ...roundTrip(d), stock: d.stock.slice(1) }, p), /card set/);
});

test('klondike: foundation move, flip, win and auto-complete', () => {
  const s = {
    tableau: [[{ c: 'S13', up: false }, { c: 'H13', up: true }], [], [], [], [], [], []],
    stock: [], waste: ['D13'], found: [12, 12, 12, 13], drawCount: 1, maxPasses: 0, pass: 0, moves: 0,
  };
  const a = K.toFoundation(s, { t: 'waste' });
  assert.equal(a.found[2], 13);
  const b = K.toFoundation(a, { t: 'tab', col: 0, index: 1 });
  assert.equal(b.tableau[0][0].up, true, 'uncovered card turns up');
  assert.ok(K.canAutoComplete(b));
  const c = K.autoStep(b);
  assert.ok(K.won(c));
  assert.equal(K.toFoundation(s, { t: 'tab', col: 0, index: 0 }), null);
});

test('klondike: passes limit and random play keeps all 52 cards', () => {
  const lim = { ...K.fromPuzzle(GAMES.klondike('medium', 3)), maxPasses: 1 };
  let s = lim;
  while (s.stock.length) s = K.draw(s);
  assert.equal(K.draw(s), null, 'no redeal with one pass');
  const p = GAMES.klondike('medium', 11);
  const r = rng(5);
  s = K.fromPuzzle(p);
  for (let i = 0; i < 400; i++) {
    const h = K.hint(s);
    if (!h) break;
    if (h.draw || r() < 0.2) { s = K.draw(s) || s; continue; }
    s = h.to === 'found' ? K.toFoundation(s, h.from) : K.toTableau(s, h.from, h.to);
    assert.ok(s);
  }
  K.validate(roundTrip(s), p);
});

test('spider: runs, completing K→A, dealing, save round trip', () => {
  const p = GAMES.spider('easy', 4);
  const s = S.fromPuzzle(p);
  assert.equal(s.tableau.length, 10);
  assert.equal(s.stock.length, 50);
  const d = S.deal(s);
  assert.equal(d.stock.length, 40);
  assert.ok(d.tableau.every((c) => c[c.length - 1].up));
  assert.deepEqual(S.validate(roundTrip(d), p), d);

  const run = Array.from({ length: 12 }, (_, i) => ({ c: 'H' + (13 - i), up: true }));
  const t = { tableau: [[{ c: 'S5', up: false }, ...run], [{ c: 'H1', up: true }], ...Array(8).fill([{ c: 'S9', up: true }])], stock: [], completed: [], moves: 0 };
  assert.ok(S.isRun(t.tableau[0], 1));
  assert.equal(S.isRun(t.tableau[0], 0), false);
  const done = S.move(t, 1, 0, 0);
  assert.deepEqual(done.completed, ['H']);
  assert.deepEqual(done.tableau[0], [{ c: 'S5', up: true }]);
  assert.equal(S.canDeal({ ...done, stock: ['S1'] }), false, 'no dealing onto an empty column');
  assert.equal(S.move(t, 0, 1, 2), null, 'K cannot go on a 9');
});

test('freecell: autoplay, free cells, capacity, win', () => {
  const p = GAMES.freecell('medium', 9);
  const s = F.fromPuzzle(p);
  assert.equal(s.cells.length, 3);
  assert.deepEqual(F.validate(roundTrip(s), p), s);
  const c = F.toCell(s, { t: 'tab', col: 0, index: s.tableau[0].length - 1 });
  assert.ok(c && c.cells.filter((x) => x != null).length + c.found.reduce((a, b) => a + b, 0) >= 1);
  assert.equal(F.toCell(c, { t: 'cell', i: c.cells.findIndex((x) => x != null) }), null, 'cell to cell is not a move');
  F.validate(roundTrip(c), p);
  assert.equal(F.maxMovable({ cells: [null, null], tableau: [[], ['S1'], ...Array(6).fill(['S2'])] }, false), 6);
  assert.equal(F.maxMovable({ cells: [null, null], tableau: [[], ['S1'], ...Array(6).fill(['S2'])] }, true), 3);
  // nearly solved: kings left; autoplay finishes it
  const near = { tableau: [['S13'], ['H13'], ['D13'], ['C13'], [], [], [], []], cells: [null, null], found: [12, 12, 12, 12], moves: 0 };
  assert.ok(F.won(F.autoplay(near)));
  assert.throws(() => F.validate({ ...roundTrip(s), cells: [null] }, p));
});

test('freecell: random legal play keeps the deck', () => {
  const p = GAMES.freecell('easy', 21);
  let s = F.fromPuzzle(p);
  for (let i = 0; i < 200 && !F.won(s); i++) {
    const h = F.hint(s);
    if (!h) break;
    const n = h.to === 'found' ? F.toFoundation(s, h.from) : h.to === 'cell' ? F.toCell(s, h.from) : F.toTableau(s, h.from, h.to);
    assert.ok(n, 'hint moves are legal');
    s = n;
  }
  F.validate(roundTrip(s), p);
});

test('pyramid: open cards, pairs, kings, passes', () => {
  const p = GAMES.pyramid('hard', 2);
  const s = P.fromPuzzle(p);
  assert.equal(P.children(0).join(), '1,2');
  assert.equal(P.children(27).length, 0);
  assert.ok(P.isOpen(s, 21) && !P.isOpen(s, 0));
  assert.equal(P.remove(s, [0]), null, 'covered card cannot be removed');
  const m = P.findMove(s) || P.findMove(P.draw(s));
  if (m) {
    const base = P.findMove(s) ? s : P.draw(s);
    const r = P.remove(base, m);
    assert.ok(r);
    assert.deepEqual(P.validate(roundTrip(r), p), r);
  }
  let d = s;
  while (d.stock.length) d = P.draw(d);
  assert.ok(P.canRedeal(d));
  d = P.draw(d); // pass 2 of 2
  while (d.stock.length) d = P.draw(d);
  assert.equal(P.draw(d), null, 'no third pass on hard');
  const king = { pyramid: Array(28).fill(null), stock: [], waste: ['S13'], maxPasses: 0, pass: 0, moves: 0 };
  king.pyramid[27] = 'H13';
  const k1 = P.remove(P.remove(king, [P.WASTE]), [27]);
  assert.ok(P.won(k1));
  assert.equal(P.remove({ ...king, waste: ['S5'] }, [P.WASTE]), null);
});

test('tripeaks: play ±1, covered cards, wrap, streak, save round trip', () => {
  const p = GAMES.tripeaks('easy', 6);
  const s = T.fromPuzzle(p);
  assert.equal(s.waste.length, 1);
  assert.equal(s.stock.length, 23);
  assert.equal(T.play(s, 0), null, 'a peak is covered at the start');
  const fake = { tableau: Array(28).fill(null), stock: ['S2'], waste: ['H13'], wrap: true, streak: 0, bestStreak: 0, moves: 0 };
  fake.tableau[18] = 'C1';
  const w = T.play(fake, 18);
  assert.ok(w && T.won(w) && w.streak === 1, 'K→A wraps on easy');
  assert.equal(T.play({ ...fake, wrap: false }, 18), null);
  assert.equal(T.draw(w).streak, 0);
  let x = s;
  for (let i = 0; i < 60; i++) {
    const pl = T.playable(x);
    x = pl.length ? T.play(x, pl[0]) : T.draw(x);
    if (!x) break;
  }
  if (x) assert.deepEqual(T.validate(roundTrip(x), p), x);
  assert.throws(() => T.validate({ ...roundTrip(s), waste: [] }, p));
});
