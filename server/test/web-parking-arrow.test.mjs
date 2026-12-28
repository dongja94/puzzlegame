// 주차장 탈출 / 화살표 탈출 web modules: generator determinism, solvability, timing, rules and saves.
import test from 'node:test';
import assert from 'node:assert';
import * as PG from '../web/games/parking-gen.js';
import * as PR from '../web/games/parking-rules.js';
import * as AG from '../web/games/arrow-gen.js';
import * as AR from '../web/games/arrow-rules.js';

const LEVELS = ['easy', 'medium', 'hard'];
const SEEDS = [1, 2, 3, 42, 4000000000];

/** Greedy solver: drive out any car that can leave; with reverse construction this always empties the lot. */
function solveParking(puzzle) {
  const { w, h, initial } = PR.parse(puzzle);
  let s = initial;
  while (s.cars.length) {
    let next = null;
    for (const car of s.cars) {
      for (const dir of [1, -1]) {
        if (PR.drive(w, h, s.cars, car, dir).exits) { next = PR.move(w, h, s, car.id, dir); break; }
      }
      if (next) break;
    }
    if (!next) return null;
    s = next;
  }
  return s;
}

function solveArrows(puzzle) {
  const { w, h, arrows, initial } = AR.parse(puzzle);
  let s = initial;
  while (s.alive.length) {
    const a = AR.hint(w, h, arrows, s);
    if (!a) return null;
    const r = AR.swipe(w, h, arrows, s, a.id, a.dir);
    assert.equal(r.kind, 'exit');
    s = r.state;
  }
  return s;
}

test('parking: same seed gives the same lot, different seeds differ', () => {
  for (const l of LEVELS) {
    assert.deepEqual(PG.generate(l, 123), PG.generate(l, 123));
    assert.notDeepEqual(PG.generate(l, 123), PG.generate(l, 124));
  }
});

test('parking: every generated lot is valid, full enough, solvable and fast', () => {
  const sizes = { easy: [6, 9], medium: [7, 14], hard: [8, 20] };
  for (const l of LEVELS) for (const seed of SEEDS) {
    const t = Date.now();
    const p = PG.generate(l, seed);
    assert.ok(Date.now() - t < 3000, `${l} took too long`);
    const [n, cars] = sizes[l];
    assert.equal(p.w, n); assert.equal(p.h, n);
    assert.ok(p.cars.length >= cars - 1, `${l}/${seed}: ${p.cars.length} cars`);
    const { cars: parsed } = PR.parse(p);
    const occ = new Set();
    for (const c of parsed) for (const [x, y] of PR.cells(c)) {
      assert.ok(x >= 0 && x < n && y >= 0 && y < n);
      assert.ok(!occ.has(y * n + x), 'cars overlap');
      occ.add(y * n + x);
    }
    assert.ok(solveParking(p), `${l}/${seed} not solvable`);
  }
});

test('parking: rules drive until blocked, leave at the edge, refuse a stuck car', () => {
  // 4x1 lane: car A (0..1) facing right, car B at 3 facing right
  const p = { w: 4, h: 2, cars: [{ x: 0, y: 0, len: 2, h: true, f: 1, c: 0 }, { x: 3, y: 0, len: 1, h: true, f: 1, c: 1 }, { x: 0, y: 1, len: 2, h: true, f: 1, c: 2 }] };
  const { w, h, initial } = PR.parse(p);
  assert.deepEqual(PR.drive(w, h, initial.cars, initial.cars[0], 1), { steps: 1, exits: false });
  assert.deepEqual(PR.drive(w, h, initial.cars, initial.cars[0], -1), { steps: 0, exits: true });
  const s1 = PR.move(w, h, initial, 0, 1);
  assert.equal(s1.cars.find((c) => c.id === 0).x, 1);
  assert.equal(s1.moves, 1);
  assert.equal(PR.move(w, h, s1, 0, 1), null, 'now touching car B');
  const s2 = PR.move(w, h, s1, 1, 1);
  assert.equal(s2.cars.length, 2);
  assert.equal(s2.gone[1], 1);
  assert.equal(initial.cars.length, 3, 'moves do not change the old state');
});

test('parking: save round-trip and bad saves are rejected', () => {
  const p = PG.generate('medium', 9);
  const { w, h, cars, initial } = PR.parse(p);
  const s = solveParkingPartial(p, 3);
  const back = PR.decode(JSON.parse(JSON.stringify(PR.encode(s))), w, h, cars);
  assert.deepEqual(back, { cars: s.cars, gone: Object.fromEntries(Object.entries(s.gone).map(([k, v]) => [Number(k), v])), moves: s.moves });
  assert.throws(() => PR.decode({ cars: [], gone: {}, moves: 0 }, w, h, cars)); // cars vanished without leaving
  const enc = PR.encode(initial);
  enc.cars[0].x = 99; enc.cars[0].y = 99;
  assert.throws(() => PR.decode(enc, w, h, cars));
});

function solveParkingPartial(puzzle, k) {
  const { w, h, initial } = PR.parse(puzzle);
  let s = initial;
  for (let i = 0; i < k; i++) {
    const car = s.cars.find((c) => PR.drive(w, h, s.cars, c, 1).exits || PR.drive(w, h, s.cars, c, -1).exits);
    s = PR.move(w, h, s, car.id, PR.drive(w, h, s.cars, car, 1).exits ? 1 : -1);
  }
  return s;
}

test('arrow: same seed gives the same board', () => {
  for (const l of LEVELS) {
    assert.deepEqual(AG.generate(l, 77), AG.generate(l, 77));
    assert.notDeepEqual(AG.generate(l, 77), AG.generate(l, 78));
  }
});

test('arrow: every generated board is valid, dense, solvable and fast', () => {
  const sizes = { easy: [6, 0], medium: [8, 5], hard: [10, 3] };
  for (const l of LEVELS) for (const seed of SEEDS) {
    const t = Date.now();
    const p = AG.generate(l, seed);
    assert.ok(Date.now() - t < 3000, `${l} took too long`);
    const [n, limit] = sizes[l];
    assert.equal(p.w, n); assert.equal(p.limit, limit);
    const seen = new Set();
    for (const a of p.arrows) {
      assert.ok(a.cells.length >= 2);
      for (let i = 0; i < a.cells.length; i++) {
        const c = a.cells[i];
        assert.ok(c >= 0 && c < n * n && !seen.has(c), 'cells overlap');
        seen.add(c);
        if (i) {
          const d = Math.abs((c % n) - (a.cells[i - 1] % n)) + Math.abs(Math.floor(c / n) - Math.floor(a.cells[i - 1] / n));
          assert.equal(d, 1, 'line is not connected');
        }
      }
      // the head points along the last segment
      const hd = a.cells[a.cells.length - 1], pv = a.cells[a.cells.length - 2];
      assert.equal(hd - pv, AR.DY[a.d] * n + AR.DX[a.d]);
    }
    assert.ok(seen.size / (n * n) > 0.6, `${l}/${seed} too sparse`);
    assert.ok(solveArrows(p), `${l}/${seed} not solvable`);
  }
});

test('arrow: wrong direction, blocked and exit swipes', () => {
  // 3x1: line A cells 0->1 pointing right, line B cell 2..? B occupies 2 pointing down (vertical board 3x2)
  const p = { w: 3, h: 2, limit: 3, arrows: [
    { cells: [0, 1], d: 1, c: 0 },   // → blocked by B at 2
    { cells: [2, 5], d: 2, c: 1 },   // ↓ leaves
  ] };
  const { w, h, arrows, initial } = AR.parse(p);
  assert.equal(AR.swipe(w, h, arrows, initial, 0, 3).kind, 'wrong');
  assert.deepEqual(AR.swipe(w, h, arrows, initial, 0, 1), { kind: 'blocked', steps: 0 });
  const r = AR.swipe(w, h, arrows, initial, 1, 2);
  assert.equal(r.kind, 'exit');
  assert.deepEqual(r.state.alive, [0]);
  assert.equal(AR.swipe(w, h, arrows, r.state, 0, 1).kind, 'exit');
  assert.equal(AR.swipe(w, h, arrows, r.state, 1, 2), null);
  assert.equal(AR.hint(w, h, arrows, initial).id, 1);
});

test('arrow: save round-trip and bad ids rejected', () => {
  const p = AG.generate('hard', 5);
  const { arrows, initial } = AR.parse(p);
  const s = { alive: initial.alive.slice(3), moves: 3 };
  const back = AR.decode(JSON.parse(JSON.stringify(AR.encode(s, 2, 1))), arrows);
  assert.deepEqual(back, { state: { alive: s.alive.slice().sort((a, b) => a - b), moves: 3 }, mistakes: 2, hints: 1 });
  assert.throws(() => AR.decode({ alive: [999] }, arrows));
  assert.throws(() => AR.decode(null, arrows));
});
