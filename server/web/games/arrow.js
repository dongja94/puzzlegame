// 화살표 탈출 (web) — swipe a line the way its head points to slide it out; blocked lines bounce back (mistake).
import { el, dialog } from '../ui.js';
import * as R from './arrow-rules.js';

const CSS = `
.ar-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 0;
  background: #ECE7DD; margin: -10px; padding: 10px; }
.ar-tip { color: #5D4037; font-size: 13px; text-align: center; }
.ar-board { width: 100%; display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; }
.ar-board canvas { display: block; cursor: pointer; }
.ar-wrap .actions { margin: 0; }
`;

const LINE_COLORS = ['#E53935', '#1E88E5', '#43A047', '#FB8C00', '#8E24AA', '#00ACC1', '#D81B60', '#6D4C41', '#3949AB', '#7CB342'];

export function mount(root, ctx) {
  if (!document.getElementById('ar-css')) document.head.append(el('style', { id: 'ar-css' }, CSS));
  const { w, h, limit, arrows, initial } = R.parse(ctx.puzzle);
  let state = initial, mistakes = 0, hints = 0;
  if (ctx.saved) {
    try { const p = R.decode(ctx.saved, arrows); state = p.state; mistakes = p.mistakes; hints = p.hints; } catch { /* fresh */ }
  }
  const undoStack = [];
  let reported = false, disposed = false, lostShown = false;
  const prog = new Map();  // id -> cells slid (exit or bounce animation)
  const shake = new Map(); // id -> sideways nudge
  let focus = null, focusHint = false, focusTimer = null;

  const canvas = el('canvas');
  const boardBox = el('div', { class: 'ar-board' }, canvas);
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  const hintBtn = el('button', { class: 'btn', onclick: () => hint() }, '힌트');
  root.append(el('div', { class: 'ar-wrap' },
    el('div', { class: 'ar-tip' }, '화살표 방향으로 밀어서 내보내세요 · 누르면 나갈 길 보기'),
    boardBox,
    el('div', { class: 'actions' }, undoBtn, resetBtn, hintBtn)));

  const lost = () => state.alive.length > 0 && limit > 0 && mistakes >= limit;
  const isInitial = () => state.alive.length === arrows.length && state.moves === 0;

  function refresh() {
    ctx.onSave(R.encode(state, mistakes, hints));
    ctx.setSubtitle(`남은 화살표 ${state.alive.length}개 · ${limit > 0 ? `실수 ${mistakes}/${limit}` : `실수 ${mistakes}`}`);
    undoBtn.disabled = !undoStack.length || lost() || reported;
    resetBtn.disabled = (isInitial() && mistakes === 0) || reported;
    hintBtn.disabled = reported || lost() || !state.alive.length;
    draw();
    if (!reported && state.alive.length === 0) {
      reported = true;
      undoBtn.disabled = resetBtn.disabled = hintBtn.disabled = true;
      setTimeout(() => {
        if (!disposed) ctx.onWin(`화살표 ${arrows.length}개를 모두 내보냈어요.\n실수 ${mistakes}회 · 힌트 ${hints}회`,
          { title: mistakes === 0 ? '🏆 완벽해요!' : '🎉 모두 빠져나갔어요!' });
      }, 600);
    } else if (lost() && !lostShown) {
      lostShown = true;
      setTimeout(() => {
        if (disposed) return;
        dialog({
          title: '💥 실수가 너무 많아요',
          body: `막힌 화살표를 ${limit}번 밀었어요. 같은 판을 다시 하거나 새 문제를 풀어 보세요.`,
          dismissable: false,
          buttons: [
            { text: '다시 하기', onclick: () => restart(true) },
            { text: '새 문제', primary: true, onclick: () => ctx.onNewGame() },
          ],
        });
      }, 700);
    }
  }

  function showFocus(id, isHint) {
    clearTimeout(focusTimer);
    focus = id; focusHint = isHint;
    focusTimer = setTimeout(() => { focus = null; draw(); }, 1600);
    draw();
  }

  // ---- animations
  let raf = 0;
  const anims = []; // { id, kind: 'prog'|'shake', from, to, dur, start, then? }
  function run(a) {
    a.start = performance.now();
    anims.push(a);
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    if (disposed) return;
    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i];
      const t = Math.min(1, (now - a.start) / a.dur);
      if (a.kind === 'shake') shake.set(a.id, Math.sin(t * Math.PI * 4) * (1 - t) * 0.12);
      else { const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; prog.set(a.id, a.from + (a.to - a.from) * e); }
      if (t >= 1) {
        anims.splice(i, 1);
        if (a.kind === 'shake') shake.delete(a.id);
        else if (a.then) run(a.then);
        else prog.delete(a.id);
      }
    }
    draw();
    if (anims.length) raf = requestAnimationFrame(frame);
  }
  const busy = (id) => anims.some((a) => a.id === id && a.kind === 'prog');

  function swipe(id, dir) {
    if (reported || lost() || busy(id)) return;
    const res = R.swipe(w, h, arrows, state, id, dir);
    if (!res) return;
    if (res.kind === 'wrong') { run({ id, kind: 'shake', dur: 320 }); return; }
    const a = arrows[id];
    if (res.kind === 'exit') {
      undoStack.push(state);
      state = res.state;
      if (focus === id) focus = null;
      const target = res.steps + a.cells.length + 0.5;
      run({ id, kind: 'prog', from: 0, to: target, dur: 140 + 55 * target });
      refresh();
    } else {
      mistakes++;
      const reach = res.steps + 0.3;
      run({ id, kind: 'prog', from: 0, to: reach, dur: 90 + 60 * reach, then: { id, kind: 'prog', from: reach, to: 0, dur: 120 + 60 * reach } });
      showFocus(id, false);
      refresh();
    }
  }
  function undo() { if (undoStack.length && !lost() && !reported) { state = undoStack.pop(); refresh(); } }
  function restart(force) {
    if (reported || (!force && isInitial() && mistakes === 0)) return;
    undoStack.length = 0;
    state = initial; mistakes = 0; focus = null; lostShown = false;
    refresh();
  }
  function hint() {
    if (reported || lost()) return;
    const busyIds = new Set(anims.filter((a) => a.kind === 'prog').map((a) => a.id));
    const a = R.hint(w, h, arrows, state, busyIds);
    if (!a) return;
    hints++;
    showFocus(a.id, true);
    refresh();
  }

  // ---- input
  let cell = 40;
  let press = null;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const arrowAt = ([x, y]) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    if (cx < 0 || cx >= w || cy < 0 || cy >= h) return null;
    const id = R.occupancy(w, h, arrows, state.alive)[cy * w + cx];
    return id >= 0 ? id : null;
  };
  canvas.addEventListener('pointerdown', (e) => {
    press = { p: local(e), id: arrowAt(local(e)), pid: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!press || press.pid !== e.pointerId) return;
    const [x0, y0] = press.p, [x1, y1] = local(e);
    const id = press.id;
    press = null;
    if (id == null) return;
    const dx = x1 - x0, dy = y1 - y0;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > cell * 0.3) {
      swipe(id, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    } else {
      showFocus(id, false);
    }
  });
  canvas.addEventListener('pointercancel', () => { press = null; });

  // ---- drawing
  function layout() {
    if (disposed) return;
    const W = boardBox.clientWidth;
    const H = Math.max(160, window.innerHeight - boardBox.getBoundingClientRect().top - 80);
    cell = Math.max(20, Math.floor(Math.min(W / w, H / h, 80)));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cell * w}px`;
    canvas.style.height = `${cell * h}px`;
    canvas.width = cell * w * dpr;
    canvas.height = cell * h * dpr;
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  const centre = (c, i) => [((i % w) + 0.5) * c, (Math.floor(i / w) + 0.5) * c];

  function drawArrow(g, c, a, p, nudgeAmt, highlighted, isHint) {
    const n = a.cells.length;
    const head = centre(c, a.cells[n - 1]);
    const u = [R.DX[a.dir], R.DY[a.dir]];
    const perp = [-u[1], u[0]];
    const nud = [perp[0] * nudgeAmt * c, perp[1] * nudgeAmt * c];
    const pt = (i) => (i < n ? centre(c, a.cells[i]) : [head[0] + u[0] * (i - n + 1) * c, head[1] + u[1] * (i - n + 1) * c]);
    const at = (t) => {
      const i = Math.floor(t), f = t - i;
      const a0 = pt(i), a1 = pt(i + 1);
      return [a0[0] + (a1[0] - a0[0]) * f, a0[1] + (a1[1] - a0[1]) * f];
    };
    const t0 = p, t1 = p + n - 1;
    const pts = [at(t0)];
    for (let i = Math.floor(t0) + 1; i < t1; i++) pts.push(pt(i));
    pts.push(at(t1));
    const path = new Path2D();
    pts.forEach(([x, y], i) => (i ? path.lineTo(x + nud[0], y + nud[1]) : path.moveTo(x + nud[0], y + nud[1])));
    const color = LINE_COLORS[a.c % LINE_COLORS.length];
    const width = c * 0.34;
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (highlighted) { g.strokeStyle = isHint ? '#66BB6A' : '#FFD54F'; g.lineWidth = width * 1.9; g.stroke(path); }
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = width * 1.15; g.stroke(path);
    g.strokeStyle = color; g.lineWidth = width; g.stroke(path);
    const s0 = [pts[0][0] + nud[0], pts[0][1] + nud[1]];
    g.fillStyle = 'rgba(255,255,255,.7)';
    g.beginPath(); g.arc(s0[0], s0[1], width * 0.22, 0, Math.PI * 2); g.fill();
    const tip = [pts[pts.length - 1][0] + nud[0], pts[pts.length - 1][1] + nud[1]];
    const front = [tip[0] + u[0] * c * 0.42, tip[1] + u[1] * c * 0.42];
    const back = [tip[0] - u[0] * c * 0.06, tip[1] - u[1] * c * 0.06];
    const tri = new Path2D();
    tri.moveTo(front[0], front[1]);
    tri.lineTo(back[0] + perp[0] * c * 0.33, back[1] + perp[1] * c * 0.33);
    tri.lineTo(back[0] - perp[0] * c * 0.33, back[1] - perp[1] * c * 0.33);
    tri.closePath();
    g.fillStyle = color; g.fill(tri);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = c * 0.025; g.stroke(tri);
  }

  function draw() {
    const g = canvas.getContext('2d');
    const c = cell, W = c * w, H = c * h;
    g.fillStyle = '#FBF8F1';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#D7CFC0';
    for (let i = 0; i < w * h; i++) { const [x, y] = centre(c, i); g.beginPath(); g.arc(x, y, c * 0.06, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#BCAAA4'; g.lineWidth = c * 0.05; g.strokeRect(0, 0, W, H);
    const occ = R.occupancy(w, h, arrows, state.alive);
    if (focus != null && state.alive.includes(focus)) {
      // dotted way out from the head; the first blocking cell gets a red ring
      const a = arrows[focus];
      for (const cellIdx of R.ray(w, h, a)) {
        const [x, y] = centre(c, cellIdx);
        const o = occ[cellIdx];
        if (o >= 0 && o !== a.id) {
          g.strokeStyle = '#E53935'; g.lineWidth = c * 0.08;
          g.beginPath(); g.arc(x, y, c * 0.42, 0, Math.PI * 2); g.stroke();
          break;
        }
        g.fillStyle = focusHint ? 'rgba(46,125,50,.55)' : 'rgba(69,90,100,.55)';
        g.beginPath(); g.arc(x, y, c * 0.09, 0, Math.PI * 2); g.fill();
      }
    }
    const alive = new Set(state.alive);
    for (const a of arrows) {
      const p = prog.get(a.id);
      if (!alive.has(a.id) && p == null) continue;
      drawArrow(g, c, a, p ?? 0, shake.get(a.id) ?? 0, focus === a.id, focusHint);
    }
  }

  const ro = new ResizeObserver(() => layout());
  ro.observe(boardBox);
  window.addEventListener('resize', layout);
  layout();
  refresh();

  return () => {
    disposed = true;
    clearTimeout(focusTimer);
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('resize', layout);
  };
}
