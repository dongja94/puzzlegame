// 칠교 맞추기 — pure geometry and rules (no DOM). Port of Android tangram/Tangram.kt TangramRules.
// World units: the whole set makes a 4×4 square (area 16). Points are {x, y}, y points down.

const H = Math.SQRT1_2;
const COS = [1, H, 0, -H, -1, -H, 0, H];
const SIN = [0, H, 1, H, 0, -H, -1, -H];

const mk = (label, local, area) => {
  const center = { x: local.reduce((s, p) => s + p.x, 0) / local.length, y: local.reduce((s, p) => s + p.y, 0) / local.length };
  return { label, local, area, center };
};
const P = (x, y) => ({ x, y });

export const KINDS = {
  L: mk('큰 삼각형', [P(0, 0), P(4, 0), P(2, 2)], 4),
  M: mk('중간 삼각형', [P(0, 0), P(2, 0), P(0, 2)], 2),
  S: mk('작은 삼각형', [P(0, 0), P(2, 0), P(1, 1)], 1),
  Q: mk('정사각형', [P(0, 0), P(1, 1), P(0, 2), P(-1, 1)], 2),
  P: mk('평행사변형', [P(0, 0), P(2, 0), P(3, 1), P(1, 1)], 2),
};

/** Piece ids 0..6. */
export const PIECES = ['L', 'L', 'M', 'S', 'S', 'Q', 'P'];
export const ZONE = 10;
const TRAY_PORTRAIT = 7.3;
const TRAY_WIDE = 9.8;
export const SNAP = 0.6;

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function worldSize(wide) {
  return wide ? [ZONE + TRAY_WIDE, ZONE] : [ZONE, ZONE + TRAY_PORTRAIT];
}

/** Rotated by rot×45° (clockwise on screen), mirrored first when flip, centre at (x, y). */
export function polygon(kind, p) {
  const k = KINDS[kind];
  const r = ((p.rot % 8) + 8) % 8;
  return k.local.map((v) => {
    let dx = v.x - k.center.x;
    const dy = v.y - k.center.y;
    if (p.flip) dx = -dx;
    return P(p.x + dx * COS[r] - dy * SIN[r], p.y + dx * SIN[r] + dy * COS[r]);
  });
}

export const piecePolygons = (s) => s.placements.map((p, i) => polygon(PIECES[i], p));

export const centroid = (poly) => P(poly.reduce((a, p) => a + p.x, 0) / poly.length, poly.reduce((a, p) => a + p.y, 0) / poly.length);

export function area(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

export function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** The placement that puts kind exactly on poly, or null. */
export function matchPlacement(kind, poly, eps = 1e-6) {
  if (poly.length !== KINDS[kind].local.length) return null;
  const c = centroid(poly);
  for (const flip of [false, true]) {
    for (let rot = 0; rot < 8; rot++) {
      const cand = polygon(kind, { rot, flip, x: c.x, y: c.y });
      if (cand.every((v) => poly.some((u) => dist(u, v) < eps))) return { rot, flip, x: c.x, y: c.y };
    }
  }
  return null;
}

/** Puzzle JSON → { name, guide, solution: [{k, poly}], startRot, startFlip }. */
export function parse(data) {
  const solution = data.solution.map((o) => {
    const poly = [];
    for (let i = 0; i + 1 < o.p.length; i += 2) poly.push(P(+o.p[i], +o.p[i + 1]));
    if (!KINDS[o.k]) throw new Error('bad piece kind');
    return { k: o.k, poly };
  });
  if (solution.length !== 7 || data.rot.length !== 7 || data.flip.length !== 7) throw new Error('bad tangram puzzle');
  return { name: String(data.name), guide: !!data.guide, solution, startRot: data.rot.map(Number), startFlip: data.flip.map(Boolean) };
}

/** Solution vertices on the outline of the target (snap points). */
export function outlineVertices(puzzle) {
  const polys = puzzle.solution.map((s) => s.poly);
  const out = [];
  for (const poly of polys) {
    for (const v of poly) {
      if (out.some((o) => dist(o, v) < 1e-6)) continue;
      let boundary = false;
      for (let k = 0; k < 16 && !boundary; k++) {
        const a = (k * Math.PI) / 8 + 0.1;
        const x = v.x + 0.03 * Math.cos(a), y = v.y + 0.03 * Math.sin(a);
        if (!polys.some((p) => inside(p, x, y))) boundary = true;
      }
      if (boundary) out.push(v);
    }
  }
  return out;
}

/** Moves piece id so its vertex nearest a snap point (outline vertex or another piece's vertex) lands on it, if closer than SNAP. */
export function snap(outline, s, id) {
  const mine = polygon(PIECES[id], s.placements[id]);
  const anchors = [...outline];
  s.placements.forEach((p, j) => { if (j !== id) anchors.push(...polygon(PIECES[j], p)); });
  let best = SNAP, shift = null;
  for (const v of mine) {
    for (const a of anchors) {
      const d = dist(v, a);
      if (d < best) { best = d; shift = P(a.x - v.x, a.y - v.y); }
    }
  }
  if (!shift) return s;
  const placements = s.placements.slice();
  const p = placements[id];
  placements[id] = { ...p, x: p.x + shift.x, y: p.y + shift.y };
  return { ...s, placements };
}

/** Fraction of the target covered by pieces (sampled on a 0.08 grid). */
export function coverage(puzzle, s) {
  const target = puzzle.solution.map((t) => t.poly);
  const pieces = piecePolygons(s);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of target) for (const v of p) { minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
  const step = 0.08;
  let total = 0, covered = 0;
  for (let x = minX + 0.0137; x < maxX; x += step) {
    for (let y = minY + 0.0291; y < maxY; y += step) {
      if (target.some((t) => inside(t, x, y))) {
        total++;
        if (pieces.some((p) => inside(p, x, y))) covered++;
      }
    }
  }
  return total === 0 ? 0 : covered / total;
}

export const isSolved = (puzzle, s) => coverage(puzzle, s) >= 0.98;

const inZone = (p) => p.x >= 0 && p.x <= ZONE && p.y >= 0 && p.y <= ZONE;

/** Tray positions: rows (L L) (M Q S S) (P), centred in the tray area. */
export function trayPlacements(puzzle, wide) {
  const rows = [[0, 1], [2, 5, 3, 4], [6]];
  const gap = 0.45;
  const [w, h] = worldSize(wide);
  const trayX0 = wide ? ZONE + 0.2 : 0;
  const trayW = wide ? w - ZONE - 0.2 : w;
  const result = new Array(7);
  const boxes = rows.map((row) => row.map((id) => {
    const poly = polygon(PIECES[id], { rot: puzzle.startRot[id], flip: puzzle.startFlip[id], x: 0, y: 0 });
    const mx = Math.min(...poly.map((v) => v.x)), my = Math.min(...poly.map((v) => v.y));
    return { id, minX: mx, minY: my, w: Math.max(...poly.map((v) => v.x)) - mx, h: Math.max(...poly.map((v) => v.y)) - my };
  }));
  const totalH = boxes.reduce((a, r) => a + Math.max(...r.map((b) => b.h)), 0) + gap * (rows.length - 1);
  let y = wide ? (h - totalH) / 2 : ZONE + 0.4 + Math.max(0, (h - ZONE - 0.4 - totalH) / 2);
  for (const r of boxes) {
    const rowW = r.reduce((a, b) => a + b.w, 0) + gap * (r.length - 1);
    const rowH = Math.max(...r.map((b) => b.h));
    let x = trayX0 + (trayW - rowW) / 2;
    for (const b of r) {
      result[b.id] = { rot: puzzle.startRot[b.id], flip: puzzle.startFlip[b.id], x: x - b.minX, y: y + (rowH - b.h) / 2 - b.minY };
      x += b.w + gap;
    }
    y += rowH + gap;
  }
  return result;
}

export const initialState = (puzzle, wide) => ({ placements: trayPlacements(puzzle, wide), order: [0, 1, 2, 3, 4, 5, 6], moves: 0, wide });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** After the window changes shape, pieces still in the tray move to the new tray. */
export function relayout(puzzle, s, wide) {
  const tray = trayPlacements(puzzle, wide);
  const [w, h] = worldSize(wide);
  const placements = s.placements.map((p, i) => (!inZone(p) ? tray[i] : { ...p, x: clamp(p.x, 0.2, w - 0.2), y: clamp(p.y, 0.2, h - 0.2) }));
  return { ...s, placements, wide };
}

/** Keeps a dropped piece inside the world. */
export function clampPlacement(s, id) {
  const [w, h] = worldSize(s.wide);
  const placements = s.placements.slice();
  const p = placements[id];
  placements[id] = { ...p, x: clamp(p.x, 0.2, w - 0.2), y: clamp(p.y, 0.2, h - 0.2) };
  return { ...s, placements };
}

/** Solution pieces already covered exactly by a matching piece. */
export function placedSolutionPieces(puzzle, s) {
  const polys = piecePolygons(s);
  return puzzle.solution.map(({ k, poly: target }) =>
    polys.some((pp, i) => PIECES[i] === k && pp.every((v) => target.some((t) => dist(t, v) < 0.05))));
}

/** Next solution piece to show as a hint (not hinted yet, not placed yet), or -1. */
export function nextHint(puzzle, s, hints) {
  const placed = placedSolutionPieces(puzzle, s);
  for (let j = 0; j < puzzle.solution.length; j++) if (!hints.includes(j) && !placed[j]) return j;
  return -1;
}

// ---- save ("이어서 하기"), same shape as Android TangramSave
export function encode(s, hints) {
  return {
    placements: s.placements.map((p) => ({ rot: p.rot, flip: p.flip, x: p.x, y: p.y })),
    order: s.order.slice(),
    moves: s.moves,
    wide: s.wide,
    hints: hints.slice(),
  };
}

export function decode(o) {
  if (!o || !Array.isArray(o.placements) || o.placements.length !== 7) throw new Error('bad save');
  const placements = o.placements.map((p) => {
    const q = { rot: Number(p.rot) | 0, flip: !!p.flip, x: Number(p.x), y: Number(p.y) };
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) throw new Error('bad save');
    return q;
  });
  const order = (o.order || []).map(Number);
  if (order.slice().sort((a, b) => a - b).join() !== '0,1,2,3,4,5,6') throw new Error('bad save');
  const hints = (o.hints || []).map(Number);
  if (!hints.every((h) => Number.isInteger(h) && h >= 0 && h < 7)) throw new Error('bad save');
  return { state: { placements, order, moves: Number(o.moves) || 0, wide: !!o.wide }, hints };
}
