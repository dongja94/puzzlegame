// 창고 정리 (web) — keyboard / swipe / on-screen buttons, undo, restart.
import { el } from '../ui.js';
import * as R from './sokoban-rules.js';

const CSS = `
.sk-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 0; }
.sk-board { width: 100%; display: flex; align-items: center; justify-content: center; touch-action: none; }
.sk-board canvas { display: block; }
.sk-pad { display: grid; grid-template-columns: repeat(3, 52px); grid-template-rows: repeat(2, 46px); gap: 6px; }
.sk-pad .btn { padding: 0; font-size: 20px; }
.sk-wrap .actions { margin: 0; }
`;

export function mount(root, ctx) {
  if (!document.getElementById('sk-css')) document.head.append(el('style', { id: 'sk-css' }, CSS));
  const { level: lv, state: initial } = R.parse(ctx.puzzle.map);
  const optimal = ctx.puzzle.optimalPushes;
  let state = initial;
  if (ctx.saved) { try { state = R.decode(ctx.saved, lv, initial); } catch { state = initial; } }
  const undoStack = [];
  let reported = false;

  const canvas = el('canvas');
  const boardBox = el('div', { class: 'sk-board' }, canvas);
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  const dirBtn = (label, dir, area) => el('button', { class: 'btn', style: `grid-area:${area}`, onclick: () => step(dir) }, label);
  const pad = el('div', { class: 'sk-pad' }, dirBtn('▲', 0, '1/2'), dirBtn('◀', 3, '2/1'), dirBtn('▼', 2, '2/2'), dirBtn('▶', 1, '2/3'));
  root.append(el('div', { class: 'sk-wrap' }, boardBox, pad, el('div', { class: 'actions' }, undoBtn, resetBtn)));

  const isInitial = () => state.player === initial.player && state.boxes.join() === initial.boxes.join();

  function step(dir) {
    if (reported) return;
    const next = R.move(lv, state, dir);
    if (!next) return;
    undoStack.push(state);
    state = next;
    changed();
  }
  function undo() { if (undoStack.length && !reported) { state = undoStack.pop(); changed(); } }
  function restart() { if (!isInitial() && !reported) { undoStack.length = 0; state = initial; changed(); } }

  function changed() {
    ctx.onSave(R.encode(state));
    draw();
    if (!reported && R.solved(lv, state)) {
      reported = true;
      const best = state.pushes <= optimal ? '\n최소 밀기로 풀었어요! 🏆' : `\n(최소 밀기 ${optimal}회)`;
      ctx.onWin(`이동 ${state.moves}회 · 밀기 ${state.pushes}회${optimal ? best : ''}`);
    }
  }

  // ---- drawing
  let cell = 32;
  function layout() {
    const W = boardBox.clientWidth;
    // room left in the window under the board top, minus the direction pad and buttons below it
    const H = Math.max(160, window.innerHeight - boardBox.getBoundingClientRect().top - 170);
    cell = Math.max(16, Math.floor(Math.min(W / lv.width, H / lv.height, 72)));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cell * lv.width}px`;
    canvas.style.height = `${cell * lv.height}px`;
    canvas.width = cell * lv.width * dpr;
    canvas.height = cell * lv.height * dpr;
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function rrect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  function draw() {
    const g = canvas.getContext('2d');
    const c = cell;
    g.clearRect(0, 0, c * lv.width, c * lv.height);
    for (let i = 0; i < lv.width * lv.height; i++) {
      const x = (i % lv.width) * c, y = ((i / lv.width) | 0) * c;
      if (lv.walls.has(i)) {
        g.fillStyle = '#6D4C41'; g.fillRect(x, y, c, c);
        g.fillStyle = '#5D4037'; g.fillRect(x, y + c * 0.48, c, c * 0.06); g.fillRect(x + c * 0.48, y, c * 0.06, c * 0.48);
      } else if (lv.floor.has(i)) {
        g.fillStyle = '#EFE6D2'; g.fillRect(x, y, c, c);
        g.strokeStyle = '#E2D6BC'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, c - 1, c - 1);
        if (lv.goals.has(i)) {
          g.fillStyle = '#E85D4A'; g.beginPath(); g.arc(x + c / 2, y + c / 2, c * 0.14, 0, Math.PI * 2); g.fill();
        }
      }
    }
    for (const b of state.boxes) {
      const x = (b % lv.width) * c, y = ((b / lv.width) | 0) * c;
      const onGoal = lv.goals.has(b);
      rrect(g, x + c * 0.1, y + c * 0.1, c * 0.8, c * 0.8, c * 0.12);
      g.fillStyle = onGoal ? '#4FB286' : '#D9A441'; g.fill();
      g.strokeStyle = onGoal ? '#2E7D5B' : '#9C6B1E'; g.lineWidth = Math.max(1.5, c * 0.06); g.stroke();
      g.beginPath();
      g.moveTo(x + c * 0.22, y + c * 0.22); g.lineTo(x + c * 0.78, y + c * 0.78);
      g.moveTo(x + c * 0.78, y + c * 0.22); g.lineTo(x + c * 0.22, y + c * 0.78);
      g.stroke();
    }
    // worker: a navy circle looking in the last direction
    const px = (state.player % lv.width) * c + c / 2, py = ((state.player / lv.width) | 0) * c + c / 2;
    g.fillStyle = '#1E3A5F'; g.beginPath(); g.arc(px, py, c * 0.34, 0, Math.PI * 2); g.fill();
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][state.lastDir];
    g.fillStyle = '#fff';
    for (const s of [-1, 1]) {
      const ex = px + dx * c * 0.13 + (dy !== 0 ? s * c * 0.12 : 0);
      const ey = py + dy * c * 0.13 + (dx !== 0 ? s * c * 0.12 : 0);
      g.beginPath(); g.arc(ex, ey, c * 0.07, 0, Math.PI * 2); g.fill();
    }
    undoBtn.disabled = !undoStack.length || reported;
    resetBtn.disabled = isInitial() || reported;
    ctx.setSubtitle(`이동 ${state.moves} · 밀기 ${state.pushes}${optimal ? ` (최소 ${optimal})` : ''}`);
  }

  // ---- input: keyboard and swipe
  function onKey(e) {
    if (document.querySelector('.dim')) return;
    const dir = { ArrowUp: 0, w: 0, W: 0, ArrowRight: 1, d: 1, D: 1, ArrowDown: 2, s: 2, S: 2, ArrowLeft: 3, a: 3, A: 3 }[e.key];
    if (dir !== undefined) { e.preventDefault(); step(dir); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
    if (e.key === 'u' || e.key === 'U' || e.key === 'Backspace') { e.preventDefault(); undo(); }
  }
  window.addEventListener('keydown', onKey);

  let start = null;
  boardBox.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY }; boardBox.setPointerCapture?.(e.pointerId); });
  boardBox.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const th = Math.max(24, cell * 0.6);
    if (Math.abs(dx) < th && Math.abs(dy) < th) return;
    step(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    start = { x: e.clientX, y: e.clientY }; // keep dragging to walk further
  });
  const end = () => { start = null; };
  boardBox.addEventListener('pointerup', end);
  boardBox.addEventListener('pointercancel', end);

  const ro = new ResizeObserver(layout);
  ro.observe(root);
  window.addEventListener('resize', layout);
  layout();
  ctx.onSave(R.encode(state));
  if (R.solved(lv, state)) changed();

  return () => {
    ro.disconnect();
    window.removeEventListener('resize', layout);
    window.removeEventListener('keydown', onKey);
  };
}
