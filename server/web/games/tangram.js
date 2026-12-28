// 칠교 맞추기 (web) — drag pieces into the silhouette, tap to rotate 45°, flip the parallelogram, hints, undo.
import { el } from '../ui.js';
import * as R from './tangram-rules.js';

const CSS = `
.tg-wrap { flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; gap: 6px; min-height: 0; background: #E0F2F1; border-radius: 14px; padding: 6px; }
.tg-tip { color: #004D40; font-size: 13px; text-align: center; }
.tg-board { width: 100%; display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; }
.tg-board svg { display: block; touch-action: none; }
.tg-wrap .actions { margin: 0; }
`;

const COLORS = ['#E53935', '#1E88E5', '#FDD835', '#43A047', '#8E24AA', '#FB8C00', '#00ACC1'];
const SILHOUETTE = '#37474F';
const SOLVED = '#2E7D32';
const SVGNS = 'http://www.w3.org/2000/svg';

export function mount(root, ctx) {
  if (!document.getElementById('tg-css')) document.head.append(el('style', { id: 'tg-css' }, CSS));
  const puzzle = R.parse(ctx.puzzle);
  const outline = R.outlineVertices(puzzle);

  let state = R.initialState(puzzle, false);
  let hints = [];
  if (ctx.saved) {
    try { const d = R.decode(ctx.saved); state = d.state; hints = d.hints; } catch { /* fresh start */ }
  }
  const undoStack = [];
  let solved = R.isSolved(puzzle, state);
  let reported = solved;

  const svg = document.createElementNS(SVGNS, 'svg');
  const box = el('div', { class: 'tg-board' }, svg);
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => reset() }, '처음부터');
  const flipBtn = el('button', { class: 'btn', onclick: () => flipParallelogram() }, '뒤집기');
  const hintBtn = el('button', { class: 'btn', onclick: () => hint() }, '힌트');
  const actions = el('div', { class: 'actions' }, undoBtn, resetBtn, flipBtn, hintBtn);
  const wrap = el('div', { class: 'tg-wrap' }, el('div', { class: 'tg-tip' }, '조각을 끌어 그림자를 채우세요 · 누르면 45° 회전'), box, actions);
  root.append(wrap);

  const samePlacements = (a, b) => JSON.stringify(a.placements) === JSON.stringify(b.placements);
  const onTop = (order, id) => [...order.filter((i) => i !== id), id];

  function save() { ctx.onSave(R.encode(state, hints)); }

  function changed() {
    solved = R.isSolved(puzzle, state);
    save();
    draw();
    if (solved && !reported) {
      reported = true;
      ctx.onWin(`'${puzzle.name}'을(를) ${state.moves}번 만에 맞췄어요.` + (hints.length ? `\n힌트 ${hints.length}회 사용` : '\n힌트 없이 풀었어요!'));
    }
  }

  /** Snaps piece id, puts it on top and records one undo step (unless nothing moved). */
  function commit(before, id, moved) {
    const snapped = R.snap(outline, moved, id);
    if (samePlacements(snapped, before)) { state = before; draw(); return; }
    undoStack.push(before);
    state = { ...snapped, order: onTop(before.order, id), moves: before.moves + 1 };
    changed();
  }

  function rotate(id) {
    if (solved) return;
    const p = state.placements[id];
    const placements = state.placements.slice();
    placements[id] = { ...p, rot: (p.rot + 1) % 8 };
    commit(state, id, { ...state, placements });
  }

  function flipParallelogram() {
    if (solved) return;
    const id = 6;
    const p = state.placements[id];
    const placements = state.placements.slice();
    placements[id] = { ...p, flip: !p.flip };
    commit(state, id, { ...state, placements });
  }

  function hint() {
    if (solved) return;
    const j = R.nextHint(puzzle, state, hints);
    if (j < 0) return;
    hints = [...hints, j];
    changed();
  }

  function undo() {
    if (!undoStack.length || solved) return;
    state = undoStack.pop();
    changed();
  }

  function reset() {
    if (solved) return;
    undoStack.length = 0;
    hints = [];
    state = R.initialState(puzzle, state.wide);
    changed();
  }

  // ---- layout
  let wide = state.wide;
  function layout() {
    const W = box.clientWidth || root.clientWidth || 360;
    const top = box.getBoundingClientRect().top;
    const H = Math.max(240, window.innerHeight - top - actions.offsetHeight - 24);
    const [pw, ph] = R.worldSize(false);
    const [ww, wh] = R.worldSize(true);
    wide = Math.min(W / ww, H / wh) > Math.min(W / pw, H / ph);
    if (state.wide !== wide) {
      // the tray moves; not an undo step
      state = R.relayout(puzzle, state, wide);
      undoStack.length = 0;
      save();
    }
    const [worldW, worldH] = R.worldSize(wide);
    const scale = Math.min(W / worldW, H / worldH);
    svg.setAttribute('viewBox', `0 0 ${worldW} ${worldH}`);
    svg.setAttribute('width', Math.floor(worldW * scale));
    svg.setAttribute('height', Math.floor(worldH * scale));
    draw();
  }

  const path = (poly) => 'M' + poly.map((p) => `${p.x.toFixed(4)} ${p.y.toFixed(4)}`).join(' L') + ' Z';

  function draw() {
    const [w, h] = R.worldSize(state.wide);
    const z = R.ZONE;
    let s = `<rect x="0" y="0" width="${z}" height="${z}" rx="0.4" fill="#fff"/>`;
    s += state.wide
      ? `<rect x="${z + 0.2}" y="0" width="${w - z - 0.2}" height="${z}" rx="0.4" fill="#CFE8E5"/>`
      : `<rect x="0" y="${z + 0.2}" width="${z}" height="${h - z - 0.2}" rx="0.4" fill="#CFE8E5"/>`;
    const target = solved ? SOLVED : SILHOUETTE;
    for (const t of puzzle.solution) {
      s += `<path d="${path(t.poly)}" fill="${target}" stroke="${target}" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    }
    if (puzzle.guide && !solved) {
      for (const t of puzzle.solution) s += `<path d="${path(t.poly)}" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
    }
    const polys = R.piecePolygons(state);
    for (const id of state.order) {
      s += `<path d="${path(polys[id])}" fill="${COLORS[id]}" fill-opacity="0.93" stroke="rgba(0,0,0,0.35)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    }
    for (const j of hints) {
      s += `<path d="${path(puzzle.solution[j].poly)}" fill="none" stroke="#FFEB3B" stroke-width="4" stroke-dasharray="10 7" vector-effect="non-scaling-stroke"/>`;
    }
    svg.innerHTML = s;

    undoBtn.disabled = !undoStack.length || solved;
    resetBtn.disabled = solved || !(undoStack.length || state.moves > 0 || hints.length);
    flipBtn.disabled = solved;
    hintBtn.disabled = solved || hints.length >= 7;
    ctx.setSubtitle(`${puzzle.name} · 이동 ${state.moves}` + (hints.length ? ` · 힌트 ${hints.length}` : ''));
  }

  // ---- pointer input: tap rotates, drag moves
  function toWorld(e) {
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  function hit(w) {
    const polys = R.piecePolygons(state);
    const rev = state.order.slice().reverse();
    const direct = rev.find((i) => R.inside(polys[i], w.x, w.y));
    if (direct !== undefined) return direct;
    // small pieces: accept a touch just outside them too
    let best = -1, bd = 0.9;
    for (const i of rev) {
      const d = R.dist(R.centroid(polys[i]), w);
      if (d < bd) { bd = d; best = i; }
    }
    return best >= 0 ? best : null;
  }

  let press = null; // { id, startX, startY, last, before, dragging, pointerId }
  function onDown(e) {
    if (press || solved) return;
    const w = toWorld(e);
    const id = hit(w);
    if (id == null) return;
    e.preventDefault();
    svg.setPointerCapture?.(e.pointerId);
    press = { id, startX: e.clientX, startY: e.clientY, last: w, before: state, dragging: false, pointerId: e.pointerId };
  }
  function onMove(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    if (!press.dragging) {
      if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < 6) return;
      press.dragging = true;
      state = { ...state, order: onTop(state.order, press.id) };
    }
    const w = toWorld(e);
    const placements = state.placements.slice();
    const p = placements[press.id];
    placements[press.id] = { ...p, x: p.x + (w.x - press.last.x), y: p.y + (w.y - press.last.y) };
    press.last = w;
    state = { ...state, placements };
    draw();
  }
  function onUp(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const pr = press;
    press = null;
    if (pr.dragging) commit(pr.before, pr.id, R.clampPlacement(state, pr.id));
    else rotate(pr.id);
  }
  function onCancel(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    state = press.before;
    press = null;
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
  save();

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', layout);
  };
}
