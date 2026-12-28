// Web 한붓그리기 / 블록 줄 지우기: generators and rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate as genOne } from '../web/games/oneline-gen.js';
import * as O from '../web/games/oneline-rules.js';
import { generate as genBlocks } from '../web/games/blocks-gen.js';
import * as B from '../web/games/blocks-rules.js';

const LEVELS = ['easy', 'medium', 'hard'];
const MIN_TILES = { easy: 20, medium: 40, hard: 65 };
const SIZE = { easy: 5, medium: 7, hard: 9 };

test('oneline: deterministic per seed', () => {
  for (const l of LEVELS) assert.deepEqual(genOne(l, 1234), genOne(l, 1234));
  assert.notDeepEqual(genOne('medium', 1), genOne('medium', 2));
});

test('oneline: every generated puzzle carries a valid Hamiltonian solution, fast', () => {
  for (const l of LEVELS) {
    for (let s = 1; s <= 12; s++) {
      const t = Date.now();
      const json = genOne(l, s * 7919 + 3);
      const ms = Date.now() - t;
      assert.ok(ms < 3000, `${l} seed ${s} took ${ms}ms`);
      const p = O.parse(JSON.parse(JSON.stringify(json)));
      assert.equal(p.w, SIZE[l]);
      assert.ok(p.tileCount >= MIN_TILES[l], `${l}: ${p.tileCount} tiles`);
      assert.ok(O.validPath(p, p.solution), `${l} seed ${s}: solution is a stroke`);
      assert.equal(p.solution.length, p.tileCount, 'solution covers every tile');
      // replaying the solution through touch() solves the board
      let path = [p.start];
      for (const c of p.solution.slice(1)) path = O.touch(p, path, c);
      assert.ok(O.solved(p, path));
    }
  }
});

test('oneline: touch extends, retracts, cuts back; hints follow the solution', () => {
  const p = O.parse({ w: 3, h: 2, tiles: ['###', '##.'], start: 0, solution: [0, 3, 4, 1, 2] }); // cell 5 is a hole
  let path = [0];
  assert.equal(O.touch(p, path, 5), path, 'hole');
  assert.equal(O.touch(p, path, 2), path, 'not adjacent');
  path = O.touch(p, path, 1);
  path = O.touch(p, path, 2);
  assert.deepEqual(path, [0, 1, 2]);
  assert.deepEqual(O.touch(p, path, 1), [0, 1], 'step back retracts');
  assert.deepEqual(O.touch(p, path, 0), [0], 'touching a path tile cuts back to it');
  const h = O.hint(p, [0, 1, 2]);
  assert.deepEqual(h.path, [0]);
  assert.deepEqual(h.cells, [3, 4, 1]);
  assert.equal(O.agreeing(p, [0, 3, 4, 1]), 4);
  assert.ok(O.validPath(p, p.solution));
});

test('oneline: save round trip and bad saves rejected', () => {
  const json = genOne('medium', 99);
  const p = O.parse(json);
  const path = p.solution.slice(0, 10);
  const back = O.decode(JSON.parse(JSON.stringify(O.encode(path, 2))), p);
  assert.deepEqual(back, { path, hints: 2 });
  assert.throws(() => O.decode({ path: [p.solution[1]], hints: 0 }, p), 'must start at the start');
  assert.throws(() => O.decode({ path: [p.solution[0], p.solution[2]], hints: 0 }, p));
  assert.throws(() => O.decode({ path: [p.start, p.solution[1], p.start], hints: 0 }, p));
});

test('blocks: shapes match the Android catalogue', () => {
  assert.equal(B.SHAPES.length, 37);
  assert.deepEqual(B.GROUPS, [[0, 1, 2, 3], [4, 5, 6, 7, 8], [9, 10, 11, 12]]);
  assert.equal(B.findShape([[0, 0], [1, 0], [0, 1], [1, 1]]).family, 5);
});

test('blocks: generator gives the level parameters, deterministic', () => {
  const e = genBlocks('easy', 5), h = genBlocks('hard', 5);
  assert.deepEqual(genBlocks('easy', 5), e);
  assert.equal(e.target, 1500); assert.equal(e.guarantee, true); assert.deepEqual(e.weights, [5, 3, 1]);
  assert.equal(genBlocks('medium', 5).target, 3000);
  assert.equal(h.target, 5000); assert.equal(h.prefill, 6);
  assert.ok(Number.isInteger(e.seed) && e.seed >= 0);
  const s = B.initial(B.parse(h));
  assert.equal(s.board.filter((v) => v === B.STONE).length, 6);
  assert.equal(B.fullRows(s.board).length + B.fullCols(s.board).length, 0);
  assert.deepEqual(B.initial(B.parse(h)), s, 'same seed, same start');
});

test('blocks: scoring, line clear and combo', () => {
  assert.equal(B.lineBonus(1), 20); assert.equal(B.lineBonus(2), 60); assert.equal(B.lineBonus(4), 200);
  assert.equal(B.comboBonus(1, 1), 0); assert.equal(B.comboBonus(3, 2), 40);
  const p = { seed: 7, target: 1500, prefill: 0, weights: [5, 3, 1], guarantee: false };
  const s5 = B.findShape([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]).id;
  const s3 = B.findShape([[0, 0], [1, 0], [2, 0]]).id;
  const board = new Array(64).fill(0);
  let s = { board, tray: [s5, s3, s5], deals: 1, score: 0, combo: 0, placed: 0 };
  let r = B.place(p, s, 0, 0, 0); // row 0: x 0..4
  assert.equal(r.lines, 0); assert.equal(r.gained, 5);
  r = B.place(p, r.state, 1, 5, 0); // row 0 full
  assert.equal(r.lines, 1); assert.equal(r.gained, 3 + 20);
  assert.equal(r.state.combo, 1);
  assert.ok(r.state.board.slice(0, 8).every((v) => v === 0), 'row cleared');
  assert.equal(r.cleared.length, 8);
  assert.equal(B.place(p, r.state, 1, 0, 0), null, 'used slot');
  assert.equal(B.place(p, r.state, 2, 5, 3), null, 'off the board');
  // last slot used → a new deal arrives
  r = B.place(p, r.state, 2, 0, 7);
  assert.equal(r.state.deals, 2);
  assert.ok(r.state.tray.every((t) => t >= 0));
  assert.deepEqual(r.state.tray, B.deal(p, r.state.board, 1));
});

test('blocks: deals are deterministic, guarantee gives a fitting piece, game over', () => {
  const p = { seed: 42, target: 1500, prefill: 0, weights: [5, 3, 1], guarantee: true };
  const empty = new Array(64).fill(0);
  assert.deepEqual(B.deal(p, empty, 3), B.deal(p, empty, 3));
  // a board with a single free cell: only the dot fits, and the guarantee must deal one
  const nearlyFull = new Array(64).fill(1);
  for (let i = 0; i < 64; i += 9) nearlyFull[i] = 0; // diagonal free → no line is full
  const dot = B.findShape([[0, 0]]).id;
  for (let k = 0; k < 20; k++) {
    const t = B.deal(p, nearlyFull, k);
    assert.ok(t.some((id) => B.fitsAnywhere(nearlyFull, B.SHAPES[id])), `deal ${k} fits`);
  }
  const s5 = B.findShape([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]).id;
  assert.equal(B.gameOver({ board: nearlyFull, tray: [s5, -1, -1] }), true);
  assert.equal(B.gameOver({ board: nearlyFull, tray: [s5, dot, -1] }), false);
});

test('blocks: save round trip and bad saves rejected', () => {
  const p = B.parse(genBlocks('hard', 11));
  let s = B.initial(p);
  for (let n = 0; n < 6; n++) {
    let done = false;
    for (let slot = 0; slot < 3 && !done; slot++) {
      if (s.tray[slot] < 0) continue;
      for (let y = 0; y < 8 && !done; y++) for (let x = 0; x < 8 && !done; x++) {
        const r = B.place(p, s, slot, x, y);
        if (r) { s = r.state; done = true; }
      }
    }
  }
  assert.ok(s.placed > 0);
  assert.deepEqual(B.decode(JSON.parse(JSON.stringify(B.encode(s)))), s);
  assert.throws(() => B.decode({ ...B.encode(s), board: [1, 2] }));
  assert.throws(() => B.decode({ ...B.encode(s), tray: [0, 99, -1] }));
});
