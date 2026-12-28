// 조각 채우기 (web) — drag pieces from the tray onto the board, tap to rotate, 회전/뒤집기 buttons, hints, undo.
import { el } from '../ui.js';
import * as R from './poly-rules.js';

const CSS = `
.pl-wrap { flex: 1; display: flex; flex-direction: column; gap: 6px; min-height: 0; }
.pl-top { display: flex; align-items: center; gap: 6px; padding: 0 2px; }
.pl-top .tip { flex: 1; font-size: 13px; color: #555; line-height: 1.3; }
.pl-board { width: 100%; touch-action: none; user-select: none; -webkit-user-select: none; }
.pl-board svg { display: block; touch-action: none; }
.pl-wrap .actions { margin: 0; }
`;

const COLORS = ['#E57373', '#64B5F6', '#81C784', '#FFB74D', '#BA68C8', '#4DD0E1', '#F06292', '#AED581', '#FFD54F', '#9575CD', '#4DB6AC', '#FF8A65'];
const SVGNS = 'http://www.w3.org/2000/svg';

function darken(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

function bbox(lat, cells) {
  const pts = cells.flatMap(lat.polygon);
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

function insideConvex(poly, x, y) {
  let pos = false, neg = false;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    const cr = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (cr > 0) pos = true;
    if (cr < 0) neg = true;
  }
  return !(pos && neg);
}

const near = (p, q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;

export function mount(root, ctx) {
  if (!document.getElementById('pl-css')) document.head.append(el('style', { id: 'pl-css' }, CSS));
  const puzzle = R.parse(ctx.puzzle);
  const lat = puzzle.lat;
  const n = puzzle.pieces.length;
  const initial = R.initialState(puzzle);
  let state = initial;
  if (ctx.saved) { try { state = R.decode(ctx.saved, puzzle); } catch { state = initial; } }
  const undoStack = [];
  let selected = -1;
  let reported = R.solved(puzzle, state);

  const svg = document.createElementNS(SVGNS, 'svg');
  const box = el('div', { class: 'pl-board' }, svg);
  const rotBtn = el('button', { class: 'btn', onclick: () => transform(selected, 'rotate') }, '회전');
  const flipBtn = el('button', { class: 'btn', onclick: () => transform(selected, 'flip') }, '뒤집기');
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => reset() }, '처음부터');
  const hintBtn = el('button', { class: 'btn', onclick: () => hint() }, '힌트');
  const actions = el('div', { class: 'actions' }, undoBtn, resetBtn, hintBtn);
  root.append(el('div', { class: 'pl-wrap' },
    el('div', { class: 'pl-top' }, el('div', { class: 'tip' }, '조각을 끌어 판에 놓고, 누르면 돌아가요'), rotBtn, flipBtn),
    box, actions));

  const isSolved = () => R.solved(puzzle, state);

  function push(next) {
    if (!next) return;
    undoStack.push(state);
    state = next;
    changed();
  }

  function changed() {
    ctx.onSave(R.encode(state));
    draw();
    if (!reported && isSolved()) {
      reported = true;
      ctx.onWin(`조각 ${n}개로 판을 빈틈없이 채웠어요.` + (state.hints > 0 ? `\n힌트 ${state.hints}회` : ''));
    }
  }

  function transform(i, op) { push(R.transform(puzzle, state, i, op)); }
  function hint() {
    const h = R.hint(puzzle, state);
    if (!h) return;
    selected = h.piece;
    push(h.state);
  }
  function undo() { if (undoStack.length && !isSolved()) { state = undoStack.pop(); changed(); } }
  function reset() {
    if (isSolved()) return;
    undoStack.length = 0;
    state = R.initialState(puzzle);
    selected = -1;
    changed();
  }

  // ---- layout (px)
  let L = null;
  function computeLayout(w, h, pad) {
    const wide = w > h * 1.1;
    const split = 0.56;
    const boardArea = wide ? { l: 0, t: 0, r: w * split, b: h } : { l: 0, t: 0, r: w, b: h * split };
    const trayArea = wide ? { l: w * split, t: 0, r: w, b: h } : { l: 0, t: h * split, r: w, b: h };
    const bb = bbox(lat, puzzle.board);
    const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const scale = Math.max(1, Math.min((boardArea.r - boardArea.l - 2 * pad) / bw, (boardArea.b - boardArea.t - 2 * pad) / bh));
    const origin = { x: (boardArea.l + boardArea.r) / 2 - (bb[0] + bw / 2) * scale, y: (boardArea.t + boardArea.b) / 2 - (bb[1] + bh / 2) * scale };
    const tray = { l: trayArea.l + pad / 2, t: trayArea.t + pad / 2, r: trayArea.r - pad / 2, b: trayArea.b - pad / 2 };
    const tw = tray.r - tray.l, th = tray.b - tray.t;
    let cols = 1, bestSize = -1;
    for (let c = 1; c <= n; c++) {
      const rows = Math.ceil(n / c);
      const sz = Math.min(tw / c, th / rows);
      if (sz > bestSize) { bestSize = sz; cols = c; }
    }
    const rows = Math.ceil(n / cols);
    const cw = tw / cols, rh = th / rows;
    const slots = [];
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      slots.push({ l: tray.l + c * cw, t: tray.t + r * rh, r: tray.l + (c + 1) * cw, b: tray.t + (r + 1) * rh });
    }
    return { w, h, scale, origin, tray, slots };
  }

  function slotTransform(shape, slot) {
    const bb = bbox(lat, shape);
    const pw = bb[2] - bb[0], ph = bb[3] - bb[1];
    const s = Math.min(L.scale * 0.8, ((slot.r - slot.l) * 0.84) / pw, ((slot.b - slot.t) * 0.84) / ph);
    return { s, o: { x: (slot.l + slot.r) / 2 - (bb[0] + pw / 2) * s, y: (slot.t + slot.b) / 2 - (bb[1] + ph / 2) * s } };
  }

  function layout() {
    const W = box.clientWidth || root.clientWidth || 360;
    const top = box.getBoundingClientRect().top;
    const H = Math.max(300, Math.floor(window.innerHeight - top - actions.offsetHeight - 22));
    L = computeLayout(W, H, 12);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    draw();
  }

  // ---- drawing
  const px = (p, s, o) => `${(o.x + p.x * s).toFixed(2)},${(o.y + p.y * s).toFixed(2)}`;
  const cellPoints = (c, s, o) => lat.polygon(c).map((p) => px(p, s, o)).join(' ');

  function pieceSvg(cells, s, o, color, highlight, opacity = 1) {
    const set = new Set(cells.map(R.key));
    let out = `<g opacity="${opacity}">`;
    const inner = darken(color, 0.88);
    for (const c of cells) out += `<polygon points="${cellPoints(c, s, o)}" fill="${color}" stroke="${inner}" stroke-width="${Math.max(1, s * 0.02)}"/>`;
    const edge = highlight ? '#1E3A5F' : darken(color, 0.6);
    const ew = Math.max(2, s * (highlight ? 0.09 : 0.05));
    for (const c of cells) {
      const poly = lat.polygon(c);
      for (let k = 0; k < poly.length; k++) {
        const v1 = poly[k], v2 = poly[(k + 1) % poly.length];
        const shared = lat.neighbors(c).some((nb) => set.has(R.key(nb)) && (() => { const q = lat.polygon(nb); return q.some((p) => near(p, v1)) && q.some((p) => near(p, v2)); })());
        if (!shared) {
          const a = px(v1, s, o).split(','), b = px(v2, s, o).split(',');
          out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${edge}" stroke-width="${ew}" stroke-linecap="round"/>`;
        }
      }
    }
    return out + '</g>';
  }

  function draw() {
    if (!L) return;
    const solvedNow = isSolved();
    const t = L.tray;
    let s = `<rect x="${t.l}" y="${t.t}" width="${t.r - t.l}" height="${t.b - t.t}" rx="16" fill="rgba(0,0,0,0.07)"/>`;
    for (const c of puzzle.board) s += `<polygon points="${cellPoints(c, L.scale, L.origin)}" fill="#E9E3D5" stroke="#CFC5B0" stroke-width="${Math.max(1, L.scale * 0.025)}"/>`;
    const d = drag;
    for (const [k, cells] of Object.entries(state.placed)) {
      const i = Number(k);
      if (d && d.piece === i) continue;
      s += pieceSvg(cells, L.scale, L.origin, COLORS[i % COLORS.length], i === selected && !solvedNow);
    }
    for (let i = 0; i < state.shapes.length; i++) {
      if (state.placed[i] || (d && d.piece === i)) continue;
      const { s: ps, o } = slotTransform(state.shapes[i], L.slots[i]);
      s += pieceSvg(state.shapes[i], ps, o, COLORS[i % COLORS.length], i === selected);
    }
    if (d) {
      const shape = state.shapes[d.piece];
      const color = COLORS[d.piece % COLORS.length];
      const target = { x: d.pos.x + d.grab.x, y: d.pos.y + d.grab.y };
      const spot = R.nearestPlacement(puzzle, state, d.piece, shape, toUnit(target), 0.9);
      if (spot) for (const c of spot) s += `<polygon points="${cellPoints(c, L.scale, L.origin)}" fill="${color}" fill-opacity="0.35"/>`;
      const ctr = R.center(lat, shape);
      s += pieceSvg(shape, L.scale, { x: target.x - ctr.x * L.scale, y: target.y - ctr.y * L.scale }, color, true, 0.9);
    }
    svg.innerHTML = s;

    const canEdit = selected >= 0 && selected < n && !solvedNow;
    rotBtn.disabled = !canEdit;
    flipBtn.disabled = !canEdit;
    undoBtn.disabled = !undoStack.length || solvedNow;
    resetBtn.disabled = solvedNow || (!undoStack.length && state.moves === 0 && state.hints === 0 && !Object.keys(state.placed).length);
    hintBtn.disabled = solvedNow;
    ctx.setSubtitle(`${puzzle.label} · 조각 ${Object.keys(state.placed).length}/${n}`);
  }

  // ---- pointer input
  const toUnit = (p) => ({ x: (p.x - L.origin.x) / L.scale, y: (p.y - L.origin.y) / L.scale });
  function localPos(e) {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pieceAt(pos) {
    for (const [k, cells] of Object.entries(state.placed)) {
      for (const c of cells) {
        const poly = lat.polygon(c).map((p) => ({ x: L.origin.x + p.x * L.scale, y: L.origin.y + p.y * L.scale }));
        if (insideConvex(poly, pos.x, pos.y)) return Number(k);
      }
    }
    for (let i = 0; i < state.shapes.length; i++) {
      const sl = L.slots[i];
      if (!state.placed[i] && pos.x >= sl.l && pos.x <= sl.r && pos.y >= sl.t && pos.y <= sl.b) return i;
    }
    return -1;
  }

  let press = null;
  let drag = null; // { piece, pos, grab }
  function onDown(e) {
    if (press || !L || isSolved()) return;
    const pos = localPos(e);
    const i = pieceAt(pos);
    if (i < 0) return;
    e.preventDefault();
    svg.setPointerCapture?.(e.pointerId);
    press = { i, start: pos, pointerId: e.pointerId };
  }
  function onMove(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const pos = localPos(e);
    if (!drag) {
      if (Math.hypot(pos.x - press.start.x, pos.y - press.start.y) < 6) return;
      const i = press.i;
      selected = i;
      // a piece on the board keeps its grip; one from the tray floats just above the finger
      let grab;
      if (state.placed[i]) {
        const c = R.center(lat, state.placed[i]);
        grab = { x: L.origin.x + c.x * L.scale - press.start.x, y: L.origin.y + c.y * L.scale - press.start.y };
      } else {
        grab = { x: 0, y: -L.scale * 1.2 };
      }
      drag = { piece: i, pos, grab };
    }
    drag.pos = pos;
    draw();
  }
  function onUp(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const pr = press;
    press = null;
    if (drag) {
      const d = drag;
      drag = null;
      const next = R.drop(puzzle, state, d.piece, toUnit({ x: d.pos.x + d.grab.x, y: d.pos.y + d.grab.y }));
      if (next) push(next); else draw();
    } else {
      selected = pr.i;
      transform(pr.i, 'rotate');
    }
  }
  function onCancel(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    press = null;
    drag = null;
    draw();
  }
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onCancel);

  const ro = new ResizeObserver(() => layout());
  ro.observe(box);
  window.addEventListener('resize', layout);
  layout();
  ctx.onSave(R.encode(state));

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', layout);
  };
}
