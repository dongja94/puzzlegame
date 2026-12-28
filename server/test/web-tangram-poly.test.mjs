// Web 칠교 맞추기 / 조각 채우기: generators, geometry and rules (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as TG from '../web/games/tangram-gen.js';
import * as T from '../web/games/tangram-rules.js';
import * as PG from '../web/games/poly-gen.js';
import * as P from '../web/games/poly-rules.js';

const LEVELS = ['easy', 'medium', 'hard'];
const roundTrip = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------- tangram
test('tangram: generator is deterministic and uses the right catalogue', () => {
  for (const lv of LEVELS) {
    for (let seed = 1; seed <= 20; seed++) {
      const a = TG.generate(lv, seed);
      assert.deepEqual(a, TG.generate(lv, seed));
      assert.ok(TG.shapes(lv).some((s) => s.name === a.name));
      assert.equal(a.guide, lv === 'easy');
      assert.equal(a.solution.length, 7);
      assert.equal(a.rot.length, 7);
      if (lv === 'easy') assert.ok(a.flip.every((f) => f === false));
    }
  }
  assert.equal(TG.EASY_SHAPES.length + TG.MEDIUM_SHAPES.length + TG.HARD_SHAPES.length, 21);
});

test('tangram: every catalogue target is the seven pieces, fits the zone, and its solution reaches ≥98% coverage', () => {
  for (const shape of [...TG.EASY_SHAPES, ...TG.MEDIUM_SHAPES, ...TG.HARD_SHAPES]) {
    const sol = TG.solutionOf(shape);
    assert.deepEqual(sol.map((s) => s.k).sort(), [...T.PIECES].sort(), shape.name);
    const area = sol.reduce((a, s) => a + T.area(s.poly), 0);
    assert.ok(Math.abs(area - 16) < 1e-6, `${shape.name} area ${area}`);
    for (const s of sol) for (const v of s.poly) assert.ok(v.x > -1e-9 && v.x < T.ZONE + 1e-9 && v.y > -1e-9 && v.y < T.ZONE + 1e-9, shape.name);

    // put each piece exactly on its solution polygon (pieces of one kind are interchangeable)
    const puzzle = T.parse({ name: shape.name, guide: false, solution: sol.map(({ k, poly }) => ({ k, p: poly.flatMap((v) => [v.x, v.y]) })), rot: [0, 0, 0, 0, 0, 0, 0], flip: Array(7).fill(false) });
    const used = new Set();
    const placements = T.PIECES.map((k) => {
      const j = puzzle.solution.findIndex((s, idx) => s.k === k && !used.has(idx));
      used.add(j);
      const m = T.matchPlacement(k, puzzle.solution[j].poly);
      assert.ok(m, `${shape.name}: piece ${k} matches its solution polygon`);
      return m;
    });
    const state = { placements, order: [0, 1, 2, 3, 4, 5, 6], moves: 0, wide: false };
    const cov = T.coverage(puzzle, state);
    assert.ok(cov >= 0.98, `${shape.name} coverage ${cov}`);
    assert.ok(T.isSolved(puzzle, state));
    assert.deepEqual(T.placedSolutionPieces(puzzle, state), Array(7).fill(true));
    assert.equal(T.nextHint(puzzle, state, []), -1);
    // the starting tray is not solved
    assert.ok(!T.isSolved(puzzle, T.initialState(puzzle, false)));
  }
});

test('tangram: rotation, flip, snapping, tray layout and relayout', () => {
  // 8 rotations of 45° bring a piece back; area is preserved; flip mirrors the parallelogram
  const p0 = { rot: 0, flip: false, x: 3, y: 3 };
  for (const k of Object.keys(T.KINDS)) {
    const base = T.polygon(k, p0);
    for (let r = 0; r < 8; r++) assert.ok(Math.abs(T.area(T.polygon(k, { ...p0, rot: r })) - T.KINDS[k].area) < 1e-9);
    T.polygon(k, { ...p0, rot: 8 }).forEach((v, i) => assert.ok(T.dist(v, base[i]) < 1e-9));
  }
  const pf = T.polygon('P', { ...p0, flip: true });
  assert.equal(T.matchPlacement('P', pf).flip, true);
  // rotating by 90° turns (1,0) offsets into (0,1): check one vertex of the small triangle
  const s0 = T.polygon('S', p0), s2 = T.polygon('S', { ...p0, rot: 2 });
  const c = T.centroid(s0);
  const v = { x: s0[0].x - c.x, y: s0[0].y - c.y }, w = { x: s2[0].x - c.x, y: s2[0].y - c.y };
  assert.ok(Math.abs(w.x + v.y) < 1e-9 && Math.abs(w.y - v.x) < 1e-9);

  const puzzle = T.parse(TG.generate('easy', 5));
  const outline = T.outlineVertices(puzzle);
  assert.ok(outline.length >= 3);
  // a piece dropped near an outline vertex snaps onto it
  const s = T.initialState(puzzle, false);
  const id = 3;
  const poly = T.polygon(T.PIECES[id], s.placements[id]);
  const target = outline[0];
  const moved = { ...s, placements: s.placements.map((pl, i) => (i === id ? { ...pl, x: pl.x + target.x - poly[0].x + 0.3, y: pl.y + target.y - poly[0].y - 0.2 } : pl)) };
  const snapped = T.snap(outline, moved, id);
  assert.ok(T.polygon(T.PIECES[id], snapped.placements[id]).some((q) => T.dist(q, target) < 1e-9));
  // far away: no snap
  const far = { ...s, placements: s.placements.map((pl, i) => (i === id ? { ...pl, x: 5, y: 5 } : pl)) };
  assert.deepEqual(T.snap([], { ...far, placements: far.placements.map((pl, i) => (i === id ? pl : { ...pl, x: -50, y: -50 })) }, id).placements[id], far.placements[id]);

  // tray pieces sit outside the target zone and inside the world, in both layouts
  for (const wide of [false, true]) {
    const [W, H] = T.worldSize(wide);
    for (const pl of T.trayPlacements(puzzle, wide)) {
      assert.ok(wide ? pl.x > T.ZONE : pl.y > T.ZONE);
      assert.ok(pl.x > 0 && pl.x < W && pl.y > 0 && pl.y < H);
    }
  }
  const r = T.relayout(puzzle, s, true);
  assert.equal(r.wide, true);
  assert.deepEqual(r.placements, T.trayPlacements(puzzle, true));
});

test('tangram: save round-trip and rejection of bad saves', () => {
  const puzzle = T.parse(TG.generate('hard', 9));
  const s = T.initialState(puzzle, true);
  const st = { ...s, placements: s.placements.map((p, i) => (i === 2 ? { rot: 3, flip: true, x: 4.25, y: 6.125 } : p)), order: [1, 0, 3, 4, 5, 6, 2], moves: 4 };
  const d = T.decode(roundTrip(T.encode(st, [2, 5])));
  assert.deepEqual(d.state, st);
  assert.deepEqual(d.hints, [2, 5]);
  assert.throws(() => T.decode({ ...T.encode(st, []), order: [0, 0, 1, 2, 3, 4, 5] }));
  assert.throws(() => T.decode({ ...T.encode(st, []), placements: [] }));
  assert.throws(() => T.decode({ ...T.encode(st, [9]) }));
});

// ---------------------------------------------------------------- poly
test('poly: lattice rotations and flips', () => {
  for (const lat of [P.SQUARE, P.TRI]) {
    const shape = lat === P.SQUARE ? [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 1, 0]] : P.boardCells(true, 2, 2).slice(0, 3);
    let s = lat.normalize(shape);
    const start = s;
    for (let i = 0; i < lat.turns; i++) s = P.rotate(lat, s);
    assert.ok(P.sameShape(s, start), `${lat.name}: full turn`);
    assert.ok(P.sameShape(P.flip(lat, P.flip(lat, start)), start), `${lat.name}: double flip`);
    assert.ok(P.connected(lat, P.rotate(lat, start)));
    // rotation keeps triangle cells valid (a+b+c ∈ {-1,-2}) and swaps their orientation
    if (lat === P.TRI) {
      for (const c of shape) {
        const r = lat.rot(c);
        assert.ok([-1, -2].includes(r[0] + r[1] + r[2]));
        assert.notEqual(lat.isUp(r), lat.isUp(c));
      }
    }
  }
  assert.equal(P.orientations(P.SQUARE, [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]]).length, 1); // O
  assert.equal(P.orientations(P.SQUARE, [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 1, 0]]).length, 8); // L
  // the big triangle board of side n has n² cells
  for (const n of [5, 7]) assert.equal(P.boardCells(true, n, n).length, n * n);
});

test('poly: every generated puzzle is exactly covered by its solution, pieces match, deterministic and fast', () => {
  const grids = new Set();
  for (const lv of LEVELS) {
    for (let seed = 1; seed <= 25; seed++) {
      const t0 = Date.now();
      const data = PG.generate(lv, seed);
      const ms = Date.now() - t0;
      assert.ok(ms < 3000, `${lv}/${seed} took ${ms}ms`);
      assert.deepEqual(data, PG.generate(lv, seed));
      grids.add(`${lv}:${data.grid}`);
      const p = P.parse(data);
      const cells = p.solution.flat().map(P.key);
      assert.equal(cells.length, p.board.length);
      assert.equal(new Set(cells).size, p.board.length);
      assert.ok(cells.every((k) => p.boardSet.has(k)));
      for (let i = 0; i < p.pieces.length; i++) {
        assert.ok(P.connected(p.lat, p.solution[i]));
        assert.equal(P.freeKey(p.lat, p.pieces[i]), P.freeKey(p.lat, p.solution[i]), `${lv}/${seed} piece ${i} is an orientation of its solution`);
      }
      const k = p.pieces.length;
      if (lv === 'easy') assert.ok(k >= 4 && k <= 5);
      if (lv === 'medium') assert.ok(k >= 6 && k <= 7, `medium pieces ${k}`);
      if (lv === 'hard') assert.ok(k >= 9 && k <= 11, `hard pieces ${k}`);
    }
  }
  assert.ok(grids.has('medium:tri') && grids.has('medium:square') && grids.has('hard:tri') && grids.has('hard:square'));
});

test('poly: placing every solution piece (via drop and via hints) solves the board', () => {
  for (const lv of LEVELS) {
    for (let seed = 1; seed <= 6; seed++) {
      const p = P.parse(PG.generate(lv, seed));
      // drop: orient each piece like its solution, then drop at the solution centre
      let s = P.initialState(p);
      for (let i = 0; i < p.pieces.length; i++) {
        const shapes = s.shapes.slice();
        shapes[i] = p.lat.normalize(p.solution[i]);
        s = { ...s, shapes };
        const next = P.drop(p, s, i, P.center(p.lat, p.solution[i]));
        assert.ok(next, `${lv}/${seed}: piece ${i} drops`);
        assert.ok(P.sameCells(next.placed[i], p.solution[i]));
        s = next;
      }
      assert.ok(P.solved(p, s));
      assert.equal(s.moves, p.pieces.length);
      // hints alone also finish it
      let h = P.initialState(p);
      for (let k = 0; k < p.pieces.length && !P.solved(p, h); k++) h = P.hint(p, h).state;
      assert.ok(P.solved(p, h));
      assert.equal(P.hint(p, h), null);
    }
  }
});

test('poly: drop off the board, overlap, and rotate-in-place', () => {
  const p = P.parse(PG.generate('easy', 3));
  let s = P.initialState(p);
  assert.equal(P.drop(p, s, 0, { x: -20, y: -20 }), null); // nothing changes
  const h = P.hint(p, s).state; // piece 0 placed at its solution
  const i = Object.keys(h.placed).map(Number)[0];
  // another piece cannot be dropped onto occupied cells: nearest free spot (if any) avoids them
  const j = (i + 1) % p.pieces.length;
  const d = P.drop(p, h, j, P.center(p.lat, p.solution[i]));
  if (d) assert.ok(!d.placed[j].some((c) => h.placed[i].some((q) => P.key(q) === P.key(c))));
  // dragging a placed piece off the board returns it to the tray (moves unchanged)
  const back = P.drop(p, h, i, { x: -20, y: -20 });
  assert.ok(back && !back.placed[i] && back.moves === h.moves);
  // rotating a placed piece keeps the same cell count
  const r = P.transform(p, h, i, 'rotate');
  assert.equal(r.shapes[i].length, p.pieces[i].length);
  s = P.transform(p, s, 0, 'flip');
  assert.equal(P.freeKey(p.lat, s.shapes[0]), P.freeKey(p.lat, p.pieces[0]));
});

test('poly: save round-trip and rejection of bad saves', () => {
  const p = P.parse(PG.generate('hard', 4));
  let s = P.initialState(p);
  s = P.hint(p, s).state;
  s = P.hint(p, s).state;
  s = P.transform(p, s, p.pieces.length - 1, 'rotate');
  const d = P.decode(roundTrip(P.encode(s)), p);
  assert.deepEqual(d, roundTrip(s));
  assert.throws(() => P.decode({ ...P.encode(s), shapes: [] }, p));
  const bad = P.encode(s);
  bad.placed = { 0: [[99, 99, 0]] };
  assert.throws(() => P.decode(bad, p));
});
