// Web 강 건너기 / 천칭 저울 rules: solver optimum per puzzle, moves, adversarial scale, stage ids.
import test from 'node:test';
import assert from 'node:assert';
import * as R from '../web/games/river-model.js';
import { stageList as riverStages } from '../web/games/river-stages.js';
import * as B from '../web/games/balance-model.js';
import { stageList as balanceStages } from '../web/games/balance-stages.js';

// minimum moves (time for bridges) from the README table; null = impossible
const README = {
  fwgc: 7, mc2: 5, dogcat3: 3, dogcat2: null, weight: 7,
  mc3: 11, mc3row: 13, jealous3: 11, soldiers: 13, torch4: 17, torch4b: 15,
  mc4b3: 9, mc4b2: null, mc5b3: 11, torch5: 29, jealous4: 9, family: 17, jealous4b2: null,
};

test('river: 18 puzzles with the README optimum (impossible ones detected)', () => {
  assert.equal(R.PUZZLES.length, 18);
  for (const p of R.PUZZLES) {
    const o = R.optimum(p);
    const got = o ? (p.isBridge ? o.cost : o.moves) : null;
    assert.equal(got, README[p.id], p.id);
    assert.equal(got, p.expected, p.id);
  }
});

test('river: replaying the optimal steps with cross() wins without failures', () => {
  for (const p of R.PUZZLES) {
    const o = R.optimum(p);
    if (!o) continue;
    let s = R.initialState();
    for (const g of o.steps) {
      const r = R.cross(p, s, g);
      assert.ok(!r.error && !r.failure, `${p.id}: ${r.error || r.failure}`);
      s = r.next;
    }
    assert.equal(s.mask, p.full, p.id);
  }
});

test('river: illegal boats and rule violations', () => {
  const p = R.byId('fwgc'); // 0 farmer, 1 wolf, 2 goat, 3 cabbage
  const s = R.initialState();
  assert.match(R.cross(p, s, 0).error, /아무도/);
  assert.match(R.cross(p, s, 0b0010).error, /노를 저을/); // wolf alone cannot row
  assert.match(R.cross(p, s, 0b0111).error, /까지만/); // over capacity
  const r = R.cross(p, s, 0b0001); // farmer leaves wolf+goat+cabbage
  assert.ok(r.failure && r.failure.includes('늑대가 염소를'));
  assert.equal(R.cross(p, s, 0b0101).failure, null); // farmer + goat is fine
  const w = R.byId('weight');
  assert.match(R.cross(w, R.initialState(), 0b0011).error, /무게 초과/);
  const t = R.byId('torch4');
  // slow pair first then back: going over the limit fails
  let st = R.initialState();
  st = R.cross(t, st, 0b1100).next; // 10
  st = R.cross(t, st, 0b0100).next; // +5 = 15
  assert.match(R.cross(t, st, 0b0101).failure, /시간 초과/); // +5 = 20
});

test('river: hint from a mid-game state is a legal optimal continuation', () => {
  const p = R.byId('mc3');
  const o = R.optimum(p);
  let s = R.initialState();
  s = R.cross(p, s, o.steps[0]).next;
  const sol = R.solve(p, s.mask, s.boatRight);
  assert.equal(sol.moves, o.moves - 1);
  assert.ok(R.moves(p, s.mask, s.boatRight).includes(sol.steps[0]));
});

test('river: stage ids match Android and nothing reveals impossibility', () => {
  const list = riverStages();
  assert.deepEqual(list.groups.map((g) => g.title), ['쉬움', '보통', '어려움']);
  const ids = list.groups.flatMap((g) => g.stages.map((s) => s.id));
  assert.deepEqual(ids, Object.keys(README));
  for (const st of list.groups.flatMap((g) => g.stages)) assert.ok(!/불가능/.test(st.info), st.id);
});

// ---------------------------------------------------------------- balance
test('balance: 15 stages, ids stage1..15, every stage solvable in exactly maxWeighings', () => {
  const all = B.stages();
  assert.equal(all.length, 15);
  assert.deepEqual(all.map((s) => s.id), Array.from({ length: 15 }, (_, i) => `stage${i + 1}`));
  for (const s of all) {
    const st = B.state(B.initialCandidates(s), s);
    assert.ok(B.solvable(st, s.maxWeighings, s.findOnly), `${s.id} solvable`);
    assert.ok(!B.solvable(st, s.maxWeighings - 1, s.findOnly), `${s.id} minimal`);
  }
  const ids = balanceStages().groups.flatMap((g) => g.stages.map((x) => x.id)).sort((a, b) => +a.slice(5) - +b.slice(5));
  assert.deepEqual(ids, all.map((s) => s.id));
});

test('balance: outcome and adversarial weigh stay consistent with the candidates', () => {
  const s = B.byId('stage1'); // 3 coins, heavy, 1 weighing
  assert.equal(B.outcome({ coin: 0, sign: 1 }, [0], [1]), 1);
  assert.equal(B.outcome({ coin: 1, sign: 1 }, [0], [1]), -1);
  assert.equal(B.outcome({ coin: 2, sign: 1 }, [0], [1]), 0);
  for (let t = 0; t < 20; t++) {
    const r = B.weigh(B.initialCandidates(s), [0], [1], s, 0);
    assert.equal(r.cands.length, 1);
    assert.ok(r.cands.every((c) => B.outcome(c, [0], [1]) === r.result));
  }
  // a bad weighing (coin vs reference-less coin pair that leaves 2 suspects) is punished: the scale balances
  const s2 = B.byId('stage2'); // 4 coins light, 2 weighings
  const r2 = B.weigh(B.initialCandidates(s2), [0, 1], [2, 3], s2, 1);
  assert.equal(r2.cands.length, 2); // the adversary keeps two options open
});

test('balance: correct strategy wins stage1, guessing fails', () => {
  const s = B.byId('stage1');
  const r = B.weigh(B.initialCandidates(s), [0], [1], s, 0);
  const answer = r.cands[0].coin;
  assert.equal(B.judge(r.cands, s, answer, 1).success, true);
  const wrong = (answer + 1) % 3;
  const v = B.judge(r.cands, s, wrong, 1);
  assert.equal(v.success, false);
  assert.equal(v.possible, false);
  // guessing before weighing: possible but not certain
  const g = B.judge(B.initialCandidates(s), s, 0, 1);
  assert.equal(g.success, false);
  assert.equal(g.possible, true);
  assert.equal(g.options, 3);
});

test('balance: the classic 12-coin stage (if present) can be won by playing the solver strategy against the adversary', () => {
  // Generic check on every stage: greedily pick a weighing that keeps the position solvable for every outcome.
  for (const s of B.stages().filter((x) => x.total <= 13)) {
    let cands = B.initialCandidates(s);
    for (let k = s.maxWeighings; k > 0 && !B.done(B.state(cands, s), s.findOnly); k--) {
      const move = findMove(s, cands, k);
      assert.ok(move, `${s.id}: a good weighing exists`);
      cands = B.weigh(cands, move.left, move.right, s, k - 1).cands;
    }
    const st = B.state(cands, s);
    assert.ok(B.done(st, s.findOnly), `${s.id} solved`);
  }
});

// brute force over small concrete weighings (coins on each pan) — enough for stages up to 13 coins
function findMove(s, cands, k) {
  const coins = Array.from({ length: s.total }, (_, i) => i);
  const n = coins.length;
  for (let size = 1; size * 2 <= n; size++) {
    const combos = [];
    const pick = (start, acc) => {
      if (acc.length === size * 2) { combos.push(acc.slice()); return; }
      for (let i = start; i < n && combos.length < 4000; i++) { acc.push(i); pick(i + 1, acc); acc.pop(); }
    };
    pick(0, []);
    for (const c of combos) {
      const left = c.slice(0, size), right = c.slice(size);
      const groups = new Map();
      for (const f of cands) { const o = B.outcome(f, left, right); groups.set(o, [...(groups.get(o) || []), f]); }
      if ([...groups.values()].every((g) => B.solvable(B.state(g, s), k - 1, s.findOnly))) return { left, right };
    }
  }
  return null;
}
