// Sudoku rules (no DOM) — same behaviour as the Android SudokuScreen.kt.
// State: { values: number[81] (0 = empty), notes: number[81] (bit n set = note n), mistakes, hints }

export const PEERS = Array.from({ length: 81 }, (_, i) => {
  const out = [];
  for (let j = 0; j < 81; j++) {
    if (j === i) continue;
    const sameRow = ((j / 9) | 0) === ((i / 9) | 0);
    const sameCol = j % 9 === i % 9;
    const sameBox = ((j / 27) | 0) === ((i / 27) | 0) && (((j % 9) / 3) | 0) === (((i % 9) / 3) | 0);
    if (sameRow || sameCol || sameBox) out.push(j);
  }
  return out;
});
const PEER_SETS = PEERS.map((p) => new Set(p));
export const isPeer = (a, b) => PEER_SETS[a].has(b);

export const bit = (n) => 1 << n;
export const hasNote = (mask, n) => (mask & bit(n)) !== 0;
export function noteList(mask) {
  const out = [];
  for (let n = 1; n <= 9; n++) if (hasNote(mask, n)) out.push(n);
  return out;
}

export function parse(puzzle) {
  const digits = (s) => String(s).split('').map((c) => c.charCodeAt(0) - 48);
  const givens = digits(puzzle.puzzle);
  const solution = digits(puzzle.solution);
  if (givens.length !== 81 || solution.length !== 81) throw new Error('bad sudoku');
  return { givens, solution };
}

export function initialState(givens) {
  return { values: givens.slice(), notes: new Array(81).fill(0), mistakes: 0, hints: 0 };
}

export const solved = (s, solution) => s.values.every((v, i) => v === solution[i]);

/** How many of each digit are correctly placed (index 1..9). */
export function counts(s, solution) {
  const c = new Array(10).fill(0);
  s.values.forEach((v, i) => { if (v !== 0 && v === solution[i]) c[v]++; });
  return c;
}

/** Fills cell i with n for real. A wrong digit counts a mistake and does not clear peer notes. */
export function place(s, solution, i, n) {
  if (s.values[i] === n) return s;
  const wrong = solution[i] !== n;
  const values = s.values.slice(); values[i] = n;
  const notes = s.notes.slice(); notes[i] = 0;
  if (!wrong) for (const p of PEERS[i]) notes[p] &= ~bit(n);
  return { ...s, values, notes, mistakes: s.mistakes + (wrong ? 1 : 0) };
}

export function toggleNote(s, i, n) {
  if (s.values[i] !== 0) return s;
  const notes = s.notes.slice(); notes[i] ^= bit(n);
  return { ...s, notes };
}

export function erase(s, givens, i) {
  if (i < 0 || givens[i] !== 0) return s;
  if (s.values[i] === 0 && s.notes[i] === 0) return s;
  const values = s.values.slice(); values[i] = 0;
  const notes = s.notes.slice(); notes[i] = 0;
  return { ...s, values, notes };
}

/** Reveals the selected cell (or the first wrong/empty one). Returns { state, cell } or null. */
export function hint(s, givens, solution, selected) {
  let i = selected;
  if (i < 0 || givens[i] !== 0 || s.values[i] === solution[i]) {
    i = s.values.findIndex((v, k) => v !== solution[k]);
    if (i < 0) return null;
  }
  const values = s.values.slice(); values[i] = solution[i];
  const notes = s.notes.slice(); notes[i] = 0;
  for (const p of PEERS[i]) notes[p] &= ~bit(solution[i]);
  return { state: { ...s, values, notes, hints: s.hints + 1 }, cell: i };
}

// ---------------------------------------------------------------- simulation chain
// steps: [[cell, digit], ...] in the order they were tried.

/** Notes of cell i with the digits the chain rules out removed (mask). */
export function simNotesFor(s, steps, i) {
  let m = s.notes[i];
  for (const [c, n] of steps) if (c !== i && isPeer(i, c)) m &= ~bit(n);
  return m;
}

/** Number pad in simulation mode. Returns the new steps array. */
export function simInput(s, givens, steps, i, n) {
  if (i < 0 || givens[i] !== 0 || s.values[i] !== 0) return steps;
  const at = steps.findIndex(([c]) => c === i);
  let next = steps;
  if (at >= 0) {
    // trying a cell again rewinds the chain to that step: the same digit cancels it, another replaces it
    const same = steps[at][1] === n;
    next = steps.slice(0, at);
    if (same) return next;
  }
  const cand = simNotesFor(s, next, i);
  if (s.notes[i] !== 0 && !hasNote(cand, n)) return next;
  return [...next, [i, n]];
}

/** Erase in simulation mode: rewinds the chain to just before cell i. */
export function simErase(steps, i) {
  const at = steps.findIndex(([c]) => c === i);
  return at >= 0 ? steps.slice(0, at) : steps;
}

/**
 * Checks the chain as if every simulated digit were filled in.
 * Returns { steps (valid prefix), values: Map cell→digit, conflicts: Set, ok }.
 */
export function simEval(s, stepsIn) {
  const steps = [];
  for (const st of stepsIn) { if (s.values[st[0]] !== 0) break; steps.push(st); }
  const values = new Map(steps);
  const conflicts = new Set();
  for (const [c, n] of steps) for (const p of PEERS[c]) {
    if (s.values[p] === n || values.get(p) === n) { conflicts.add(p); conflicts.add(c); }
  }
  if (steps.length) for (let i = 0; i < 81; i++) {
    if (s.values[i] === 0 && !values.has(i) && s.notes[i] !== 0 && simNotesFor(s, steps, i) === 0) conflicts.add(i);
  }
  return { steps, values, conflicts, ok: steps.length > 0 && conflicts.size === 0 };
}

/** Turns the whole chain into real entries in one move. */
export function applySim(s, solution, steps) {
  const values = s.values.slice();
  const notes = s.notes.slice();
  let wrong = 0;
  for (const [c, n] of steps) {
    values[c] = n;
    notes[c] = 0;
    if (solution[c] !== n) wrong++;
    else for (const p of PEERS[c]) notes[p] &= ~bit(n);
  }
  return { ...s, values, notes, mistakes: s.mistakes + wrong };
}

// ---------------------------------------------------------------- save
export function encode(s, seconds) {
  return { values: s.values.join(''), notes: s.notes.map((m) => noteList(m).join('')), mistakes: s.mistakes, hints: s.hints, seconds };
}

/** Returns { state, seconds } or throws when the save does not belong to this puzzle. */
export function decode(o, givens) {
  const values = String(o.values).split('').map((c) => c.charCodeAt(0) - 48);
  if (values.length !== 81 || !Array.isArray(o.notes) || o.notes.length !== 81) throw new Error('bad save');
  if (values.some((v) => !(v >= 0 && v <= 9))) throw new Error('bad save');
  if (givens.some((g, i) => g !== 0 && g !== values[i])) throw new Error('other puzzle');
  const notes = o.notes.map((str) => String(str).split('').reduce((m, c) => m | bit(c.charCodeAt(0) - 48), 0));
  return { state: { values, notes, mistakes: o.mistakes | 0, hints: o.hints | 0 }, seconds: o.seconds | 0 };
}
