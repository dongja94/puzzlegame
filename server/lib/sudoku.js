'use strict';

const { createRng } = require('./rng');

// ---- helpers ---------------------------------------------------------------
const ROW = (i) => Math.floor(i / 9);
const COL = (i) => i % 9;
const BOX = (i) => Math.floor(ROW(i) / 3) * 3 + Math.floor(COL(i) / 3);

const PEERS = [];
const UNITS = []; // 27 units of 9 cells
for (let r = 0; r < 9; r++) UNITS.push([...Array(9)].map((_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push([...Array(9)].map((_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const u = [];
  const br = Math.floor(b / 3) * 3;
  const bc = (b % 3) * 3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) u.push((br + r) * 9 + bc + c);
  UNITS.push(u);
}
for (let i = 0; i < 81; i++) {
  const s = new Set();
  for (let j = 0; j < 81; j++) {
    if (j !== i && (ROW(i) === ROW(j) || COL(i) === COL(j) || BOX(i) === BOX(j))) s.add(j);
  }
  PEERS.push([...s]);
}

const bitCount = (x) => {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
};

function candidates(grid, i) {
  let used = 0;
  for (const p of PEERS[i]) if (grid[p]) used |= 1 << grid[p];
  return ~used & 0x3fe; // bits 1..9
}

// Counts solutions up to `limit` using MRV backtracking.
function countSolutions(grid, limit = 2) {
  const g = grid.slice();
  let count = 0;
  const solve = () => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = candidates(g, i);
      const c = bitCount(m);
      if (c === 0) return;
      if (c < bestCount) {
        best = i;
        bestMask = m;
        bestCount = c;
        if (c === 1) break;
      }
    }
    if (best === -1) {
      count++;
      return;
    }
    for (let v = 1; v <= 9; v++) {
      if (bestMask & (1 << v)) {
        g[best] = v;
        solve();
        if (count >= limit) return;
      }
    }
    g[best] = 0;
  };
  solve();
  return count;
}

function fullGrid(rng) {
  const g = new Array(81).fill(0);
  const fill = (i) => {
    if (i === 81) return true;
    const vals = rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const m = candidates(g, i);
    for (const v of vals) {
      if (m & (1 << v)) {
        g[i] = v;
        if (fill(i + 1)) return true;
      }
    }
    g[i] = 0;
    return false;
  };
  fill(0);
  return g;
}

// Logical grader. Returns the hardest technique needed:
// 1 = singles only, 2 = + locked candidates / naked pairs, 3 = needs more (or guessing).
function grade(grid) {
  const g = grid.slice();
  const cand = new Array(81).fill(0);
  for (let i = 0; i < 81; i++) cand[i] = g[i] ? 0 : candidates(g, i);
  let level = 1;

  const place = (i, v) => {
    g[i] = v;
    cand[i] = 0;
    for (const p of PEERS[i]) cand[p] &= ~(1 << v);
  };

  for (;;) {
    if (g.every((v) => v)) return level;
    let progress = false;
    // naked singles
    for (let i = 0; i < 81; i++) {
      if (!g[i] && bitCount(cand[i]) === 1) {
        place(i, Math.log2(cand[i]));
        progress = true;
      }
    }
    if (progress) continue;
    // hidden singles
    for (const u of UNITS) {
      for (let v = 1; v <= 9; v++) {
        const spots = u.filter((i) => !g[i] && cand[i] & (1 << v));
        if (spots.length === 1) {
          place(spots[0], v);
          progress = true;
        }
      }
    }
    if (progress) continue;
    for (let i = 0; i < 81; i++) if (!g[i] && cand[i] === 0) return 3; // contradiction (should not happen)

    // locked candidates (pointing / claiming)
    for (const u of UNITS) {
      for (let v = 1; v <= 9; v++) {
        const spots = u.filter((i) => !g[i] && cand[i] & (1 << v));
        if (spots.length < 2) continue;
        for (const other of UNITS) {
          if (other === u) continue;
          if (spots.every((s) => other.includes(s))) {
            for (const o of other) {
              if (!spots.includes(o) && !g[o] && cand[o] & (1 << v)) {
                cand[o] &= ~(1 << v);
                progress = true;
              }
            }
          }
        }
      }
    }
    // naked pairs
    for (const u of UNITS) {
      const empties = u.filter((i) => !g[i]);
      for (let a = 0; a < empties.length; a++) {
        const ca = cand[empties[a]];
        if (bitCount(ca) !== 2) continue;
        for (let b = a + 1; b < empties.length; b++) {
          if (cand[empties[b]] !== ca) continue;
          for (const o of empties) {
            if (o !== empties[a] && o !== empties[b] && cand[o] & ca) {
              cand[o] &= ~ca;
              progress = true;
            }
          }
        }
      }
    }
    if (progress) {
      level = 2;
      continue;
    }
    return 3;
  }
}

const LEVELS = {
  easy: { minClues: 36, maxClues: 40, grades: [1] },
  medium: { minClues: 29, maxClues: 33, grades: [1] },
  hard: { minClues: 22, maxClues: 27, grades: [2, 3] },
};

function digHoles(solution, rng, minClues) {
  const puzzle = solution.slice();
  const order = rng.shuffle([...Array(41).keys()]); // pairs with 180° symmetry (cell 40 = centre)
  let clues = 81;
  for (const i of order) {
    if (clues <= minClues) break;
    const j = 80 - i;
    const removed = i === j ? [i] : [i, j];
    const backup = removed.map((k) => puzzle[k]);
    removed.forEach((k) => (puzzle[k] = 0));
    if (countSolutions(puzzle, 2) !== 1) {
      removed.forEach((k, n) => (puzzle[k] = backup[n]));
    } else {
      clues -= removed.length;
    }
  }
  return { puzzle, clues };
}

function generate(level, seed) {
  const cfg = LEVELS[level];
  const rng = createRng(seed);
  let best = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const solution = fullGrid(rng);
    const { puzzle, clues } = digHoles(solution, rng, cfg.minClues);
    if (clues > cfg.maxClues) continue;
    const gr = grade(puzzle);
    const candidate = { puzzle, solution, clues, grade: gr };
    if (cfg.grades.includes(gr)) {
      best = candidate;
      break;
    }
    if (!best) best = candidate;
  }
  return {
    game: 'sudoku',
    level,
    seed,
    puzzle: best.puzzle.join(''),
    solution: best.solution.join(''),
    clues: best.clues,
    technique: best.grade,
  };
}

module.exports = { generate, countSolutions, grade };
