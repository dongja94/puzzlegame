// 블록 줄 지우기 (web) — drag the three tray pieces onto the 8×8 board, clear full rows/columns.
import { el, dialog } from '../ui.js';
import * as R from './blocks-rules.js';

const CSS = `
.bl-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 8px; min-height: 0; margin: -10px; padding: 10px; background: #1E2140; }
.bl-stage { position: relative; width: 100%; display: flex; justify-content: center; touch-action: none; }
.bl-stage canvas { display: block; touch-action: none; }
.bl-banner { position: absolute; top: 6px; left: 50%; transform: translateX(-50%); background: rgba(18,21,46,.8); color: #FFE066;
  font-weight: 700; font-size: 18px; padding: 6px 14px; border-radius: 14px; pointer-events: none; white-space: nowrap; transition: opacity .3s; }
.bl-wrap .actions { margin: 0; }
`;

const PALETTE = ['#FFC94A', '#4FC3F7', '#7CDB6E', '#FF8A65', '#BA7CFF', '#FFE066', '#4DD0B8', '#FF6FA5', '#6C8CFF', '#FF5C5C', '#3FD27A', '#FFA94D', '#59D8FF'];
const STONE_COLOR = '#8E96A8';
const color = (v) => (v >= R.STONE ? STONE_COLOR : PALETTE[(v - 1) % PALETTE.length]);

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return f < 1 ? `rgb(${ch.map((c) => Math.round(c * f)).join(',')})` : `rgb(${ch.map((c) => Math.round(c + (255 - c) * (f - 1))).join(',')})`;
}

export function mount(root, ctx) {
  if (!document.getElementById('bl-css')) document.head.append(el('style', { id: 'bl-css' }, CSS));
  const level = ctx.level;
  const params = R.parse(ctx.puzzle);
  let state = R.initial(params);
  if (ctx.saved) { try { state = R.decode(ctx.saved); } catch { /* fresh */ } }
  const undoStack = [];
  const bestKey = `mp_best_blocks_${level}`;
  let storedBest = Number(localStorage.getItem(bestKey)) || 0;
  let reached = false;
  let drag = null; // { slot, x, y, touch }
  let fx = null; // { cells: [[i, v]], start }
  let overShown = null;

  const canvas = el('canvas');
  const banner = el('div', { class: 'bl-banner', style: 'opacity:0' });
  const stage = el('div', { class: 'bl-stage' }, canvas, banner);
  const undoBtn = level === 'easy' ? el('button', { class: 'btn', onclick: () => undo() }, '되돌리기') : null;
  root.append(el('div', { class: 'bl-wrap' }, stage, undoBtn ? el('div', { class: 'actions' }, undoBtn) : null));

  let bannerTimer = null;
  function showBanner(text) {
    banner.textContent = text;
    banner.style.opacity = '1';
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { banner.style.opacity = '0'; }, 1400);
  }

  function undo() {
    if (!undoStack.length) return;
    state = undoStack.pop();
    overShown = null;
    changed();
  }

  function tryPlace(slot, gx, gy) {
    const r = R.place(params, state, slot, gx, gy);
    if (!r) return;
    undoStack.push(state);
    state = r.state;
    if (r.cleared.length) {
      fx = { cells: r.cleared, start: performance.now() };
      animate();
      let t = '';
      if (r.lines >= 2) t += `${r.lines}줄! `;
      if (state.combo >= 2) t += `콤보 x${state.combo}  `;
      showBanner(t + `+${r.gained}`);
    }
    changed();
  }

  function changed() {
    ctx.onSave(R.encode(state));
    if (state.score > storedBest) {
      storedBest = state.score;
      try { localStorage.setItem(bestKey, String(storedBest)); } catch { /* ignore */ }
    }
    if (!reached && state.score >= params.target) {
      reached = true;
      showBanner('🎯 목표 달성!');
      ctx.onWin(`목표 ${params.target.toLocaleString()}점 달성!\n점수 ${state.score.toLocaleString()}점 · 최고 ${Math.max(storedBest, state.score).toLocaleString()}점\n계속해서 최고 점수에 도전할 수 있어요.`, { keepPlaying: true, title: '🎯 목표 달성!' });
    }
    draw();
    checkOver();
  }

  function checkOver() {
    if (drag || !R.gameOver(state) || overShown === state) return;
    overShown = state;
    const best = Math.max(storedBest, state.score);
    const canUndo = level === 'easy' && undoStack.length > 0;
    // let the clear animation and the win dialog show first
    setTimeout(() => {
      if (overShown !== state || disposed) return;
      dialog({
        title: reached ? '🎉 게임 끝!' : '게임 오버',
        body: `더 놓을 곳이 없어요.\n점수 ${state.score}점 · 최고 ${best}점\n` +
          (reached ? `목표 ${params.target}점 달성!` : `목표 ${params.target}점까지 ${params.target - state.score}점 남았어요`),
        dismissable: false,
        buttons: [
          canUndo ? { text: '되돌리기', onclick: () => undo() } : { text: '나가기', onclick: () => ctx.onBack() },
          { text: '다시 하기', primary: true, onclick: () => ctx.onNewGame() },
        ],
      });
    }, reached ? 900 : 450);
  }

  // ---- layout
  let L = null;
  function layout() {
    const W = Math.max(240, stage.clientWidth);
    const H = Math.max(300, window.innerHeight - stage.getBoundingClientRect().top - (undoBtn ? 70 : 24));
    const pad = 12;
    let cell, board, slots, tray;
    if (W > H * 1.1) {
      cell = Math.min((H - 2 * pad) / 8, (W - 3 * pad) / (8 + 3.6));
      const bs = cell * 8;
      const trayW = Math.min(W - 3 * pad - bs, cell * 4.5);
      const left = (W - bs - pad - trayW) / 2, top = (H - bs) / 2;
      board = { x: left, y: top, w: bs, h: bs };
      tray = { x: left + bs + pad, y: top, w: trayW, h: bs };
      slots = [0, 1, 2].map((i) => ({ x: tray.x, y: tray.y + i * bs / 3, w: trayW, h: bs / 3 }));
    } else {
      cell = Math.min((W - 2 * pad) / 8, (H - 3 * pad) / (8 + 3.4));
      const bs = cell * 8;
      const trayH = Math.min(H - 3 * pad - bs, cell * 4);
      const top = (H - bs - pad - trayH) / 2, left = (W - bs) / 2;
      board = { x: left, y: top, w: bs, h: bs };
      tray = { x: pad, y: top + bs + pad, w: W - 2 * pad, h: trayH };
      slots = [0, 1, 2].map((i) => ({ x: tray.x + i * tray.w / 3, y: tray.y, w: tray.w / 3, h: trayH }));
    }
    const trayCell = Math.min(cell * 0.56, Math.min(...slots.map((s) => Math.min(s.w, s.h))) * 0.86 / 5);
    L = { W, H, cell, board, tray, slots, trayCell };
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    draw();
  }

  const inRect = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  /** Centre of the dragged piece: above the finger on touch so it stays visible. */
  const dragCentre = (shape, d) => (d.touch ? [d.x, d.y - shape.h * L.cell / 2 - L.cell * 1.1] : [d.x, d.y]);
  function snap(shape, [cx, cy]) {
    const gx = Math.round((cx - shape.w * L.cell / 2 - L.board.x) / L.cell);
    const gy = Math.round((cy - shape.h * L.cell / 2 - L.board.y) / L.cell);
    return R.canPlace(state.board, shape, gx, gy) ? [gx, gy] : null;
  }

  // ---- drawing
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
    g.fill();
  }
  function block(g, col, x, y, size, alpha = 1) {
    const inset = size * 0.045, s = size - inset * 2, r = s * 0.18;
    g.globalAlpha = alpha;
    g.fillStyle = shade(col, 0.68); rr(g, x + inset, y + inset, s, s, r);
    g.fillStyle = col; rr(g, x + inset, y + inset, s, s * 0.86, r);
    g.globalAlpha = alpha * 0.85;
    g.fillStyle = shade(col, 1.5); rr(g, x + inset + s * 0.16, y + inset + s * 0.1, s * 0.68, s * 0.13, s * 0.07);
    g.globalAlpha = 1;
  }

  function draw() {
    if (!L) return;
    const g = canvas.getContext('2d');
    const dpr = canvas.width / L.W || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, L.W, L.H);
    const c = L.cell, bd = L.board;
    const dragShape = drag && state.tray[drag.slot] >= 0 ? R.SHAPES[state.tray[drag.slot]] : null;

    // where the dragged piece would land, and the lines it would clear
    let ghost = [], willClear = new Set();
    if (dragShape) {
      const at = snap(dragShape, dragCentre(dragShape, drag));
      if (at) {
        ghost = dragShape.cells.map(([x, y]) => (at[1] + y) * R.BOARD + at[0] + x);
        willClear = R.clearCells(R.withShape(state.board, dragShape, at[0], at[1]));
      }
    }

    g.fillStyle = '#2A2F5C';
    rr(g, bd.x - c * 0.12, bd.y - c * 0.12, bd.w + c * 0.24, bd.h + c * 0.24, c * 0.3);
    for (let i = 0; i < 64; i++) {
      const x = bd.x + (i % 8) * c, y = bd.y + Math.floor(i / 8) * c;
      const v = state.board[i];
      if (v === 0) { g.fillStyle = '#363C72'; rr(g, x + c * 0.05, y + c * 0.05, c * 0.9, c * 0.9, c * 0.14); } else block(g, color(v), x, y, c);
    }
    if (dragShape) {
      const col = color(dragShape.family + 1);
      for (const i of ghost) block(g, col, bd.x + (i % 8) * c, bd.y + Math.floor(i / 8) * c, c, 0.4);
      g.fillStyle = 'rgba(255,255,255,.28)';
      for (const i of willClear) rr(g, bd.x + (i % 8) * c + c * 0.05, bd.y + Math.floor(i / 8) * c + c * 0.05, c * 0.9, c * 0.9, c * 0.14);
    }
    // cleared blocks pop and fade
    if (fx) {
      const p = Math.min(1, (performance.now() - fx.start) / 380);
      if (p < 1) for (const [i, v] of fx.cells) {
        const sz = c * (1 + 0.35 * p);
        block(g, color(v), bd.x + (i % 8) * c + (c - sz) / 2, bd.y + Math.floor(i / 8) * c + (c - sz) / 2, sz, 1 - p);
      }
    }

    // tray
    g.fillStyle = 'rgba(255,255,255,.08)';
    rr(g, L.tray.x, L.tray.y, L.tray.w, L.tray.h, c * 0.35);
    const tc = L.trayCell;
    for (let slot = 0; slot < 3; slot++) {
      const id = state.tray[slot];
      if (id < 0 || (drag && drag.slot === slot)) continue;
      const shape = R.SHAPES[id];
      const fits = R.fitsAnywhere(state.board, shape);
      const r = L.slots[slot];
      const ox = r.x + r.w / 2 - shape.w * tc / 2, oy = r.y + r.h / 2 - shape.h * tc / 2;
      const col = fits ? color(shape.family + 1) : '#5A5F80';
      for (const [x, y] of shape.cells) block(g, col, ox + x * tc, oy + y * tc, tc, fits ? 1 : 0.7);
    }
    // the dragged piece at full size
    if (dragShape) {
      const [cx, cy] = dragCentre(dragShape, drag);
      const col = color(dragShape.family + 1);
      for (const [x, y] of dragShape.cells) block(g, col, cx - dragShape.w * c / 2 + x * c, cy - dragShape.h * c / 2 + y * c, c, 0.95);
    }

    if (undoBtn) undoBtn.disabled = !undoStack.length;
    ctx.setSubtitle(`점수 ${state.score} / 목표 ${params.target} · 최고 ${Math.max(storedBest, state.score)}`);
  }

  let raf = 0;
  function animate() {
    cancelAnimationFrame(raf);
    const tick = () => {
      draw();
      if (fx && performance.now() - fx.start < 400) raf = requestAnimationFrame(tick); else fx = null;
    };
    raf = requestAnimationFrame(tick);
  }

  // ---- input
  const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (drag || !L || R.gameOver(state)) return;
    const [x, y] = local(e);
    const slot = L.slots.findIndex((r) => inRect(r, x, y));
    if (slot < 0 || state.tray[slot] < 0) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    drag = { slot, x, y, id: e.pointerId, touch: e.pointerType !== 'mouse' };
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    [drag.x, drag.y] = local(e);
    draw();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    const id = state.tray[d.slot];
    if (e.type === 'pointerup' && id >= 0) {
      const shape = R.SHAPES[id];
      const at = snap(shape, dragCentre(shape, d));
      if (at) { tryPlace(d.slot, at[0], at[1]); return; }
    }
    draw();
    checkOver();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  let disposed = false;
  const onResize = () => layout();
  window.addEventListener('resize', onResize);
  layout();
  requestAnimationFrame(layout);
  changed();

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    clearTimeout(bannerTimer);
    window.removeEventListener('resize', onResize);
  };
}
