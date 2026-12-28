// 한붓그리기 (web) — drag a single stroke through every tile. Undo (one stroke), restart, hint.
import { el } from '../ui.js';
import * as R from './oneline-rules.js';

const CSS = `
.ol-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 8px; min-height: 0; }
.ol-tip { color: #455A64; font-size: 13px; text-align: center; margin-top: 4px; }
.ol-board { width: 100%; display: flex; align-items: center; justify-content: center; touch-action: none; }
.ol-board canvas { display: block; touch-action: none; cursor: pointer; }
.ol-wrap .actions { margin: 0; }
`;

const TRAIL_A = [0x26, 0xa6, 0x9a];
const TRAIL_B = [0x9c, 0xcc, 0x65];
const mix = (t, a = 1) => `rgba(${TRAIL_A.map((v, i) => Math.round(v + (TRAIL_B[i] - v) * t)).join(',')},${a})`;

export function mount(root, ctx) {
  if (!document.getElementById('ol-css')) document.head.append(el('style', { id: 'ol-css' }, CSS));
  const p = R.parse(ctx.puzzle);
  let path = [p.start];
  let hints = 0;
  if (ctx.saved) { try { const s = R.decode(ctx.saved, p); path = s.path; hints = s.hints; } catch { /* fresh */ } }
  const undoStack = []; // whole strokes
  let hintCells = [];
  let reported = false;

  const canvas = el('canvas');
  const boardBox = el('div', { class: 'ol-board' }, canvas);
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  const hintBtn = el('button', { class: 'btn', onclick: () => hint() }, '힌트');
  root.append(el('div', { class: 'ol-wrap' },
    el('div', { class: 'ol-tip' }, '동그라미에서 시작해 모든 칸을 한 번씩 이어 그리세요'),
    boardBox,
    el('div', { class: 'actions' }, undoBtn, resetBtn, hintBtn)));

  const isSolved = () => R.solved(p, path);

  function commit(prev) {
    if (prev !== path) { undoStack.push(prev); }
    changed();
  }
  function undo() {
    if (!undoStack.length || isSolved()) return;
    path = undoStack.pop();
    hintCells = [];
    changed();
  }
  function restart() {
    if (path.length <= 1 || isSolved()) return;
    undoStack.push(path);
    path = [p.start];
    hintCells = [];
    changed();
  }
  function hint() {
    if (isSolved()) return;
    const h = R.hint(p, path);
    if (h.path !== path) { undoStack.push(path); path = h.path; }
    hintCells = h.cells;
    hints++;
    changed();
  }

  function changed() {
    ctx.onSave(R.encode(path, hints));
    draw();
    if (!reported && isSolved()) {
      reported = true;
      ctx.onWin(`${p.tileCount}칸을 한 번에 이어 그렸어요.${hints ? `\n힌트 ${hints}회` : ''}`, hints ? {} : { title: '🏆 완벽해요!' });
    }
  }

  // ---- drawing
  let cell = 40;
  function layout() {
    const W = Math.max(120, boardBox.clientWidth - 8);
    const H = Math.max(160, window.innerHeight - boardBox.getBoundingClientRect().top - 90);
    cell = Math.max(18, Math.floor(Math.min(W / p.w, H / p.h, 80)));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cell * p.w}px`;
    canvas.style.height = `${cell * p.h}px`;
    canvas.width = Math.round(cell * p.w * dpr);
    canvas.height = Math.round(cell * p.h * dpr);
    draw();
  }

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
    g.fill();
  }
  const centre = (i) => [((i % p.w) + 0.5) * cell, (Math.floor(i / p.w) + 0.5) * cell];

  function draw() {
    const g = canvas.getContext('2d');
    const dpr = canvas.width / (cell * p.w) || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cell * p.w, cell * p.h);
    const inset = cell * 0.06, s = cell - 2 * inset, r = cell * 0.18;
    g.fillStyle = '#DCE3E8';
    for (let i = 0; i < p.tiles.length; i++) if (p.tiles[i]) rr(g, (i % p.w) * cell + inset, Math.floor(i / p.w) * cell + inset, s, s, r);
    const n = Math.max(p.tileCount - 1, 1);
    path.forEach((i, k) => { g.fillStyle = mix(k / n, 0.45); rr(g, (i % p.w) * cell + inset, Math.floor(i / p.w) * cell + inset, s, s, r); });
    g.lineCap = 'round';
    g.lineWidth = cell * 0.26;
    for (let k = 1; k < path.length; k++) {
      g.strokeStyle = mix(k / n);
      g.beginPath(); g.moveTo(...centre(path[k - 1])); g.lineTo(...centre(path[k])); g.stroke();
    }
    // hint outlines
    g.setLineDash([cell * 0.12, cell * 0.08]);
    g.lineWidth = cell * 0.06;
    g.strokeStyle = '#FF7043';
    for (const i of hintCells) if (!path.includes(i)) {
      g.beginPath();
      g.roundRect ? g.roundRect((i % p.w) * cell + inset * 1.5, Math.floor(i / p.w) * cell + inset * 1.5, s - inset, s - inset, r) : g.rect((i % p.w) * cell + inset, Math.floor(i / p.w) * cell + inset, s, s);
      g.stroke();
    }
    g.setLineDash([]);
    // start ring and the moving end
    const [sx, sy] = centre(p.start);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(sx, sy, cell * 0.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = mix(0); g.lineWidth = cell * 0.07; g.beginPath(); g.arc(sx, sy, cell * 0.2, 0, Math.PI * 2); g.stroke();
    if (path.length > 1) {
      const [ex, ey] = centre(path[path.length - 1]);
      g.fillStyle = mix((path.length - 1) / n); g.beginPath(); g.arc(ex, ey, cell * 0.22, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex, ey, cell * 0.09, 0, Math.PI * 2); g.fill();
    }
    undoBtn.disabled = !undoStack.length || isSolved();
    resetBtn.disabled = path.length <= 1 || isSolved();
    hintBtn.disabled = isSolved();
    ctx.setSubtitle(`남은 칸 ${p.tileCount - path.length}/${p.tileCount}`);
  }

  // ---- input: one pointer stroke
  let stroke = null; // { id, before, last: [x, y] }
  const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const cellAt = ([x, y]) => {
    if (x < 0 || y < 0) return null;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    if (cx >= p.w || cy >= p.h) return null;
    const c = cy * p.w + cx;
    return p.tiles[c] ? c : null;
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (isSolved() || stroke) return;
    const pos = local(e);
    const c = cellAt(pos);
    if (c == null) return;
    const next = R.touch(p, path, c);
    // a stroke starts on a tile of the path (cutting back to it) or next to its end
    if (!path.includes(c) && next === path) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    stroke = { id: e.pointerId, before: path, last: pos };
    hintCells = [];
    path = next;
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stroke || e.pointerId !== stroke.id) return;
    e.preventDefault();
    const pos = local(e);
    const [lx, ly] = stroke.last;
    // walk in small steps so a fast swipe still goes cell by cell
    const steps = Math.max(1, Math.ceil(Math.hypot(pos[0] - lx, pos[1] - ly) / (cell * 0.2)));
    let moved = false;
    for (let i = 1; i <= steps; i++) {
      const c = cellAt([lx + (pos[0] - lx) * i / steps, ly + (pos[1] - ly) * i / steps]);
      if (c == null || c === path[path.length - 1]) continue;
      const next = R.touch(p, path, c);
      if (next !== path) { path = next; moved = true; }
    }
    stroke.last = pos;
    if (moved) draw();
  });
  const end = (e) => {
    if (!stroke || e.pointerId !== stroke.id) return;
    const before = stroke.before;
    stroke = null;
    // a stroke that changed nothing leaves no undo step
    const same = before.length === path.length && before.every((c, i) => c === path[i]);
    if (same) { path = before; draw(); return; }
    commit(before);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const onResize = () => layout();
  window.addEventListener('resize', onResize);
  requestAnimationFrame(layout);
  layout();
  ctx.onSave(R.encode(path, hints));

  return () => window.removeEventListener('resize', onResize);
}
