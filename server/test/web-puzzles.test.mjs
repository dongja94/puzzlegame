// Rules of the web sudoku / sokoban modules, checked with puzzles from the real generators.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as S from '../web/games/sudoku-rules.js';
import * as K from '../web/games/sokoban-rules.js';

const require = createRequire(import.meta.url);
const sudokuGen = require('../lib/sudoku.js');
const sokobanGen = require('../lib/sokoban.js');

const sd = () => S.parse(sudokuGen.generate('easy', 7));
const emptyCell = (s) => s.values.findIndex((v) => v === 0);

test('sudoku: correct placement clears peer notes, wrong one counts a mistake', () => {
  const { givens, solution } = sd();
  let s = S.initialState(givens);
  const i = emptyCell(s);
  const n = solution[i];
  const peer = S.PEERS[i].find((p) => s.values[p] === 0);
  s = S.toggleNote(s, peer, n);
  assert.ok(S.hasNote(s.notes[peer], n));
  const wrongDigit = (n % 9) + 1;
  const w = S.place(s, solution, i, wrongDigit);
  assert.equal(w.mistakes, 1);
  assert.ok(S.hasNote(w.notes[peer], n));
  const r = S.place(s, solution, i, n);
  assert.equal(r.mistakes, 0);
  assert.equal(r.values[i], n);
  assert.ok(!S.hasNote(r.notes[peer], n));
  assert.equal(S.place(r, solution, i, n), r);
});

test('sudoku: erase keeps givens, hint fills the selected cell', () => {
  const { givens, solution } = sd();
  let s = S.initialState(givens);
  const g = givens.findIndex((v) => v !== 0);
  assert.equal(S.erase(s, givens, g), s);
  const h = S.hint(s, givens, solution, -1);
  assert.equal(h.state.values[h.cell], solution[h.cell]);
  assert.equal(h.state.hints, 1);
});

test('sudoku: filling the solution solves it', () => {
  const { givens, solution } = sd();
  let s = S.initialState(givens);
  for (let i = 0; i < 81; i++) if (!givens[i]) s = S.place(s, solution, i, solution[i]);
  assert.ok(S.solved(s, solution));
  assert.ok(S.counts(s, solution).slice(1).every((c) => c === 9));
});

test('sudoku: simulation chain — steps, eliminations, rewind, conflicts, apply', () => {
  const { givens, solution } = sd();
  let s = S.initialState(givens);
  // two empty cells in the same row, each with notes {a, b}
  const row = [...Array(9).keys()].map((c) => c).find((r) => [...Array(9).keys()].filter((c) => !givens[r * 9 + c]).length >= 2);
  const [a, b] = [...Array(9).keys()].map((c) => row * 9 + c).filter((i) => !givens[i]);
  const x = solution[a], y = solution[b];
  s = S.toggleNote(S.toggleNote(s, a, x), a, y);
  s = S.toggleNote(S.toggleNote(s, b, x), b, y);
  let steps = S.simInput(s, givens, [], a, x);
  assert.deepEqual(steps, [[a, x]]);
  // x is eliminated from b's notes, so x can no longer be tried there
  assert.ok(!S.hasNote(S.simNotesFor(s, steps, b), x));
  assert.deepEqual(S.simInput(s, givens, steps, b, x), steps);
  steps = S.simInput(s, givens, steps, b, y);
  assert.equal(steps.length, 2);
  let ev = S.simEval(s, steps);
  assert.ok(ev.ok, 'correct chain has no conflicts');
  // tapping a's digit again rewinds to before a (cancels everything)
  assert.deepEqual(S.simInput(s, givens, steps, a, x), []);
  // another digit for a replaces the chain from a
  assert.deepEqual(S.simInput(s, givens, steps, a, y), [[a, y]]);
  // with b's notes only {y}, a=y wipes b out → b has no candidates: conflict
  const s2 = S.toggleNote(s, b, x);
  const bad = S.simInput(s2, givens, [], a, y);
  ev = S.simEval(s2, bad);
  assert.ok(ev.conflicts.has(b));
  assert.ok(!ev.ok);
  // erase rewinds
  assert.deepEqual(S.simErase(steps, b), [[a, x]]);
  // apply
  const applied = S.applySim(s, solution, steps);
  assert.equal(applied.values[a], x);
  assert.equal(applied.values[b], y);
  assert.equal(applied.mistakes, 0);
  // a filled cell ends the valid prefix
  const filled = S.place(s, solution, a, x);
  assert.equal(S.simEval(filled, steps).steps.length, 0);
});

test('sudoku: direct clash between simulated digits is a conflict', () => {
  const { givens } = sd();
  const s = S.initialState(givens);
  const row = [...Array(9).keys()].find((r) => [...Array(9).keys()].filter((c) => !givens[r * 9 + c]).length >= 2);
  const [a, b] = [...Array(9).keys()].map((c) => row * 9 + c).filter((i) => !givens[i]);
  // cells without notes accept any digit
  const steps = S.simInput(s, givens, S.simInput(s, givens, [], a, 5), b, 5);
  const ev = S.simEval(s, steps);
  assert.ok(ev.conflicts.has(a) && ev.conflicts.has(b));
});

test('sudoku: save round trip and rejection of another puzzle', () => {
  const { givens, solution } = sd();
  let s = S.initialState(givens);
  const i = emptyCell(s);
  s = S.place(S.toggleNote(s, S.PEERS[i].find((p) => !givens[p]), 3), solution, i, solution[i]);
  const o = JSON.parse(JSON.stringify(S.encode(s, 42)));
  const d = S.decode(o, givens);
  assert.deepEqual(d.state, s);
  assert.equal(d.seconds, 42);
  const other = S.parse(sudokuGen.generate('easy', 99)).givens;
  assert.throws(() => S.decode(o, other));
});

// ---------------------------------------------------------------- sokoban
const ROWS = [
  '#######',
  '#@ $ .#',
  '#  #  #',
  '#######',
];

test('sokoban: parse, walk, push, blocked moves', () => {
  const { level, state } = K.parse(ROWS);
  assert.equal(level.width, 7);
  assert.deepEqual(state.boxes, [10]);
  assert.equal(K.move(level, state, 0), null, 'wall above');
  assert.equal(K.move(level, state, 3), null, 'wall left');
  let s = K.move(level, state, 1);
  assert.equal(s.player, 9); assert.equal(s.pushes, 0);
  s = K.move(level, s, 1);
  assert.equal(s.player, 10); assert.deepEqual(s.boxes, [11]); assert.equal(s.pushes, 1);
  assert.ok(!K.solved(level, s));
  s = K.move(level, s, 1);
  assert.ok(K.solved(level, s));
  assert.equal(K.move(level, s, 1), null, 'box against wall cannot be pushed');
  assert.equal(s.moves, 3);
});

test('sokoban: box cannot push another box', () => {
  const { level, state } = K.parse(['######', '#@$$.#', '######']);
  assert.equal(K.move(level, state, 1), null);
});

test('sokoban: generated levels parse and saves round-trip', () => {
  for (const lvKey of ['easy', 'medium', 'hard']) {
    const p = sokobanGen.generate(lvKey, 3);
    const { level, state } = K.parse(p.map);
    assert.equal(state.boxes.length, p.boxes);
    assert.equal(level.goals.size, p.boxes);
    let s = state;
    for (const d of [0, 1, 2, 3, 0, 1, 2, 3]) s = K.move(level, s, d) || s;
    const back = K.decode(JSON.parse(JSON.stringify(K.encode(s))), level, state);
    assert.deepEqual(back, s);
    assert.throws(() => K.decode({ ...K.encode(s), boxes: [] }, level, state));
    assert.throws(() => K.decode({ ...K.encode(s), player: 0 }, level, state));
  }
});
