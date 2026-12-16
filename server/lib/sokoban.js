'use strict';

const { createRng } = require('./rng');

// Procedural box-pushing level generator.
//  1. build a random room
//  2. put the boxes on goal squares
//  3. breadth-first search with *pull* moves from the solved position.
//     The BFS distance of a state equals the optimal number of pushes needed to solve it,
//     so the farthest state is a guaranteed-solvable, maximally long start position.

const LEVELS = {
  easy: { boxes: 2, w: [5, 6], h: [5, 6], wallRate: 0.12, minPushes: 6, rooms: 40 },
  medium: { boxes: 3, w: [6, 7], h: [6, 7], wallRate: 0.15, minPushes: 14, rooms: 60 },
  hard: { boxes: 4, w: [7, 8], h: [7, 8], wallRate: 0.17, minPushes: 24, rooms: 80 },
};

const MAX_STATES = 250000;

function makeRoom(rng, cfg) {
  const iw = cfg.w[0] + rng.int(cfg.w[1] - cfg.w[0] + 1);
  const ih = cfg.h[0] + rng.int(cfg.h[1] - cfg.h[0] + 1);
  const W = iw + 2;
  const H = ih + 2;
  const floor = new Array(W * H).fill(false);
  for (let y = 1; y <= ih; y++) for (let x = 1; x <= iw; x++) floor[y * W + x] = true;

  // sprinkle wall blocks (single cells and short bars)
  const pieces = Math.round(iw * ih * cfg.wallRate);
  for (let k = 0; k < pieces; k++) {
    const x = 1 + rng.int(iw);
    const y = 1 + rng.int(ih);
    floor[y * W + x] = false;
    const r = rng.next();
    if (r < 0.25 && x + 1 <= iw) floor[y * W + x + 1] = false;
    else if (r < 0.5 && y + 1 <= ih) floor[(y + 1) * W + x] = false;
  }

  // remove dead ends (floor with 3+ wall neighbours) repeatedly
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < W * H; i++) {
      if (!floor[i]) continue;
      const n = [i - 1, i + 1, i - W, i + W].filter((j) => floor[j]).length;
      if (n <= 1) {
        floor[i] = false;
        changed = true;
      }
    }
  }

  // keep largest connected component
  const comp = new Array(W * H).fill(-1);
  let bestComp = -1;
  let bestSize = 0;
  let id = 0;
  for (let i = 0; i < W * H; i++) {
    if (!floor[i] || comp[i] !== -1) continue;
    const stack = [i];
    comp[i] = id;
    let size = 0;
    while (stack.length) {
      const c = stack.pop();
      size++;
      for (const j of [c - 1, c + 1, c - W, c + W]) {
        if (floor[j] && comp[j] === -1) {
          comp[j] = id;
          stack.push(j);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestComp = id;
    }
    id++;
  }
  for (let i = 0; i < W * H; i++) if (floor[i] && comp[i] !== bestComp) floor[i] = false;
  return { W, H, floor, size: bestSize };
}

function reverseSearch(room, goals) {
  const { W, floor } = room;
  const DIRS = [1, -1, W, -W];
  const n = floor.length;

  // player region normalisation: smallest index reachable
  const reach = (boxSet, start) => {
    const seen = new Uint8Array(n);
    const stack = [start];
    seen[start] = 1;
    let min = start;
    const cells = [];
    while (stack.length) {
      const c = stack.pop();
      cells.push(c);
      if (c < min) min = c;
      for (const d of DIRS) {
        const j = c + d;
        if (floor[j] && !seen[j] && !boxSet.has(j)) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    return { min, seen, cells };
  };

  const key = (boxes, p) => boxes.join(',') + '|' + p;
  const dist = new Map();
  let frontier = [];

  // start states: boxes on goals, player in every separate region
  const goalSet = new Set(goals);
  const covered = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!floor[i] || goalSet.has(i) || covered[i]) continue;
    const r = reach(goalSet, i);
    r.cells.forEach((c) => (covered[c] = 1));
    const boxes = goals.slice().sort((a, b) => a - b);
    const k = key(boxes, r.min);
    if (!dist.has(k)) {
      dist.set(k, 0);
      frontier.push({ boxes, p: r.min });
    }
  }

  let depth = 0;
  let farthest = frontier.slice();
  while (frontier.length) {
    const next = [];
    for (const st of frontier) {
      const boxSet = new Set(st.boxes);
      const { seen } = reach(boxSet, st.p);
      for (let bi = 0; bi < st.boxes.length; bi++) {
        const b = st.boxes[bi];
        for (const d of DIRS) {
          const pl = b + d; // player must stand here
          const dest = b + 2 * d; // player steps back here while pulling
          if (!seen[pl] || !floor[dest] || boxSet.has(dest)) continue;
          const nb = st.boxes.slice();
          nb[bi] = pl;
          nb.sort((x, y) => x - y);
          const nbSet = new Set(nb);
          const np = reach(nbSet, dest).min;
          const k = key(nb, np);
          if (dist.has(k)) continue;
          dist.set(k, depth + 1);
          next.push({ boxes: nb, p: np, player: dest });
        }
      }
      if (dist.size > MAX_STATES) return null;
    }
    if (next.length) {
      farthest = next;
      depth++;
    }
    frontier = next;
  }
  return { depth, farthest };
}

function render(room, goals, boxes, player) {
  const { W, H, floor } = room;
  const goalSet = new Set(goals);
  const boxSet = new Set(boxes);
  // crop to the bounding box of floor cells + 1 wall border
  let minX = W, maxX = 0, minY = H, maxY = 0;
  for (let i = 0; i < W * H; i++) {
    if (!floor[i]) continue;
    const x = i % W, y = Math.floor(i / W);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const rows = [];
  for (let y = minY - 1; y <= maxY + 1; y++) {
    let s = '';
    for (let x = minX - 1; x <= maxX + 1; x++) {
      const i = y * W + x;
      if (!floor[i]) {
        // only draw walls that touch floor (8-neighbourhood), otherwise empty space
        let touches = false;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H && floor[yy * W + xx]) touches = true;
          }
        s += touches ? '#' : '_';
        continue;
      }
      const g = goalSet.has(i), b = boxSet.has(i), p = i === player;
      s += b ? (g ? '*' : '$') : p ? (g ? '+' : '@') : g ? '.' : ' ';
    }
    rows.push(s);
  }
  return rows;
}

function generate(level, seed) {
  const cfg = LEVELS[level];
  const rng = createRng(seed);
  let best = null;
  for (let attempt = 0; attempt < cfg.rooms; attempt++) {
    const room = makeRoom(rng, cfg);
    if (room.size < cfg.boxes * 4 + 6) continue;
    const floorCells = [];
    room.floor.forEach((f, i) => f && floorCells.push(i));
    const goals = rng.shuffle(floorCells.slice()).slice(0, cfg.boxes);
    const res = reverseSearch(room, goals);
    if (!res || res.depth === 0) continue;
    const goalSet = new Set(goals);
    // prefer start states where few boxes are already on goals
    const scored = res.farthest.map((s) => ({ s, onGoal: s.boxes.filter((b) => goalSet.has(b)).length }));
    scored.sort((a, b) => a.onGoal - b.onGoal);
    const pickFrom = scored.filter((x) => x.onGoal === scored[0].onGoal);
    const st = rng.pick(pickFrom).s;
    const cand = { room, goals, st, pushes: res.depth };
    if (!best || cand.pushes > best.pushes) best = cand;
    if (best.pushes >= cfg.minPushes && attempt >= 3) break;
  }
  if (!best) return generate(level, seed + 1);
  const player = best.st.player !== undefined ? best.st.player : best.st.p;
  return {
    game: 'sokoban',
    level,
    seed,
    map: render(best.room, best.goals, best.st.boxes, player),
    boxes: cfg.boxes,
    optimalPushes: best.pushes,
  };
}

module.exports = { generate };
