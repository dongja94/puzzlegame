'use strict';

// Generates puzzles of every type/level with fixed seeds and checks them independently.
const assert = require('assert');
const sudoku = require('../lib/sudoku');
const sokoban = require('../lib/sokoban');
const { GAMES } = require('../lib/cards');

const LEVELS = ['easy', 'medium', 'hard'];
const SEEDS = (process.argv[2] || '1,2,3').split(',').map(Number);

function time(fn) {
  const t = Date.now();
  const r = fn();
  return [r, Date.now() - t];
}

function checkDeckCards(cards, expectedCount, copies) {
  assert.strictEqual(cards.length, expectedCount, 'card count');
  const counts = {};
  cards.forEach((c) => {
    assert.match(c, /^[SHDC]([1-9]|1[0-3])$/, 'card code ' + c);
    counts[c] = (counts[c] || 0) + 1;
  });
  if (copies) Object.values(counts).forEach((n) => assert.strictEqual(n, copies));
}

// --- forward sokoban solver (BFS on pushes) to double-check optimalPushes
function solveSokoban(map) {
  const H = map.length, W = Math.max(...map.map((r) => r.length));
  const cell = (x, y) => (map[y] && map[y][x]) || '_';
  const floor = [], goals = [], boxes = [];
  let player = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = cell(x, y), i = y * W + x;
      floor[i] = c !== '#' && c !== '_';
      if ('.*+'.includes(c)) goals.push(i);
      if ('$*'.includes(c)) boxes.push(i);
      if ('@+'.includes(c)) player = i;
    }
  const goalSet = new Set(goals);
  const D = [1, -1, W, -W];
  const reach = (bs, p) => {
    const seen = new Set([p]);
    const st = [p];
    while (st.length) {
      const c = st.pop();
      for (const d of D) if (floor[c + d] && !bs.has(c + d) && !seen.has(c + d)) seen.add(c + d), st.push(c + d);
    }
    return seen;
  };
  const key = (b, p) => b.slice().sort((a, c) => a - c).join(',') + '|' + Math.min(...reach(new Set(b), p));
  let frontier = [{ b: boxes, p: player }];
  const seen = new Set([key(boxes, player)]);
  for (let depth = 0; frontier.length; depth++) {
    const next = [];
    for (const s of frontier) {
      if (s.b.every((x) => goalSet.has(x))) return depth;
      const bs = new Set(s.b);
      const r = reach(bs, s.p);
      s.b.forEach((b, i) => {
        for (const d of D) {
          if (!r.has(b - d) || !floor[b + d] || bs.has(b + d)) continue;
          const nb = s.b.slice();
          nb[i] = b + d;
          const k = key(nb, b);
          if (!seen.has(k)) seen.add(k), next.push({ b: nb, p: b });
        }
      });
    }
    frontier = next;
  }
  return -1;
}

for (const seed of SEEDS) {
  for (const level of LEVELS) {
    // sudoku
    let [p, ms] = time(() => sudoku.generate(level, seed));
    const grid = p.puzzle.split('').map(Number);
    assert.strictEqual(sudoku.countSolutions(grid, 2), 1, 'sudoku unique');
    grid.forEach((v, i) => v && assert.strictEqual(v, Number(p.solution[i])));
    console.log(`sudoku   ${level.padEnd(6)} seed=${seed} clues=${p.clues} technique=${p.technique} ${ms}ms`);

    // sokoban
    [p, ms] = time(() => sokoban.generate(level, seed));
    const solved = solveSokoban(p.map);
    assert.strictEqual(solved, p.optimalPushes, 'sokoban optimal pushes');
    console.log(`sokoban  ${level.padEnd(6)} seed=${seed} boxes=${p.boxes} pushes=${p.optimalPushes} ${ms}ms`);
    if (seed === SEEDS[0]) console.log('         ' + p.map.join('\n         '));

    // cards
    for (const [name, gen] of Object.entries(GAMES)) {
      [p, ms] = time(() => gen(level, seed));
      if (name === 'klondike') checkDeckCards([...p.tableau.flat(), ...p.stock], 52, 1);
      if (name === 'spider') checkDeckCards([...p.tableau.flat(), ...p.stock], 104, 8 / p.suits);
      if (name === 'freecell') checkDeckCards(p.tableau.flat(), 52, 1);
      if (name === 'pyramid') checkDeckCards([...p.pyramid, ...p.stock], 52, 1);
      if (name === 'tripeaks') checkDeckCards([...p.tableau, ...p.stock], 52, 1);
      const extra = { klondike: `draw=${p.drawCount}`, spider: `suits=${p.suits}`, freecell: `cells=${p.freeCells}`, pyramid: `passes=${p.maxPasses}`, tripeaks: `wrap=${p.wrap}` }[name];
      console.log(`${name.padEnd(8)} ${level.padEnd(6)} seed=${seed} ${extra} verified=${p.verified} ${ms}ms`);
    }
  }
}
console.log('ALL OK');
