// 주차장 탈출 (web) — drag a car along its axis or tap it to drive forward; undo, restart.
import { el } from '../ui.js';
import * as R from './parking-rules.js';

const CSS = `
.pk-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 0;
  background: #263238; margin: -10px; padding: 10px; }
.pk-tip { color: rgba(255,255,255,.8); font-size: 13px; text-align: center; }
.pk-board { width: 100%; display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; }
.pk-board canvas { display: block; cursor: pointer; }
.pk-wrap .actions { margin: 0; }
`;

const CAR_COLORS = ['#E53935', '#1E88E5', '#FDD835', '#43A047', '#8E24AA', '#FB8C00', '#00ACC1', '#F06292'];

export function mount(root, ctx) {
  if (!document.getElementById('pk-css')) document.head.append(el('style', { id: 'pk-css' }, CSS));
  const { w, h, cars: allCars, initial } = R.parse(ctx.puzzle);
  let state = initial;
  if (ctx.saved) { try { state = R.decode(ctx.saved, w, h, allCars); } catch { state = initial; } }
  const undoStack = [];
  let reported = false;
  let disposed = false;

  const canvas = el('canvas');
  const boardBox = el('div', { class: 'pk-board' }, canvas);
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const resetBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  root.append(el('div', { class: 'pk-wrap' },
    el('div', { class: 'pk-tip' }, '차를 앞뒤로 밀어서 빼내세요 · 누르면 앞으로 출발'),
    boardBox,
    el('div', { class: 'actions' }, undoBtn, resetBtn)));

  const isInitial = () => state === initial || (state.cars.length === allCars.length && state.moves === 0 &&
    state.cars.every((c, i) => c.x === allCars[i].x && c.y === allCars[i].y));

  // ---- animated positions (in cells) of every car, departed ones parked just outside the lot
  const target = (car) => {
    const cur = state.cars.find((c) => c.id === car.id);
    if (cur) return [cur.x, cur.y];
    const dir = state.gone[car.id] ?? 1;
    if (car.h) return [dir > 0 ? w + 0.5 : -car.len - 0.5, car.y];
    return [car.x, dir > 0 ? h + 0.5 : -car.len - 0.5];
  };
  const pos = new Map(allCars.map((c) => [c.id, target(c)]));
  let anim = null; // { from: Map, start }
  function animateTo() {
    anim = { from: new Map([...pos].map(([k, v]) => [k, v.slice()])), start: performance.now() };
    requestAnimationFrame(tick);
  }
  function tick(now) {
    if (disposed || !anim) return;
    const t = Math.min(1, (now - anim.start) / 320);
    const e = 1 - Math.pow(1 - t, 3);
    for (const car of allCars) {
      const [fx, fy] = anim.from.get(car.id);
      const [tx, ty] = target(car);
      pos.set(car.id, [fx + (tx - fx) * e, fy + (ty - fy) * e]);
    }
    draw();
    if (t < 1) requestAnimationFrame(tick); else anim = null;
  }

  function apply(next) {
    undoStack.push(state);
    state = next;
    changed();
  }
  function go(id, dir) {
    if (reported) return;
    const next = R.move(w, h, state, id, dir);
    if (next) apply(next);
  }
  function undo() { if (undoStack.length && !reported) { state = undoStack.pop(); changed(); } }
  function restart() { if (!isInitial() && !reported) { undoStack.length = 0; state = initial; changed(); } }

  function changed() {
    ctx.onSave(R.encode(state));
    ctx.setSubtitle(`남은 차 ${state.cars.length}대 · 이동 ${state.moves}회`);
    undoBtn.disabled = !undoStack.length || reported;
    resetBtn.disabled = isInitial() || reported;
    animateTo();
    if (!reported && state.cars.length === 0) {
      reported = true;
      undoBtn.disabled = resetBtn.disabled = true;
      setTimeout(() => { if (!disposed) ctx.onWin(`차 ${allCars.length}대를 ${state.moves}번 만에 모두 빼냈어요.`, { title: '🎉 주차장이 비었어요!' }); }, 450);
    }
  }

  // ---- input: tap = drive forward, drag along the axis = drive that way
  let cell = 40;
  let press = null;
  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const carAt = ([x, y]) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    return state.cars.find((c) => R.occupies(c, cx, cy)) || null;
  };
  canvas.addEventListener('pointerdown', (e) => {
    press = { p: local(e), car: carAt(local(e)), id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!press || press.id !== e.pointerId) return;
    const [x0, y0] = press.p;
    const [x1, y1] = local(e);
    const car = press.car;
    press = null;
    if (!car) return;
    const dx = x1 - x0, dy = y1 - y0;
    const along = car.h ? dx : dy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * 0.3) go(car.id, car.f); // a tap
    else if (Math.abs(along) > cell * 0.3) go(car.id, along > 0 ? 1 : -1);
  });
  canvas.addEventListener('pointercancel', () => { press = null; });

  // ---- drawing
  function layout() {
    if (disposed) return;
    const W = boardBox.clientWidth;
    const H = Math.max(160, window.innerHeight - boardBox.getBoundingClientRect().top - 80);
    cell = Math.max(24, Math.floor(Math.min(W / w, H / h, 90)));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cell * w}px`;
    canvas.style.height = `${cell * h}px`;
    canvas.width = cell * w * dpr;
    canvas.height = cell * h * dpr;
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function rrect(g, x, y, ww, hh, r) {
    r = Math.max(0, Math.min(r, ww / 2, hh / 2));
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r);
    g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath();
  }

  function drawCar(g, car, px, py) {
    const c = cell;
    const len = car.len * c, across = c;
    // a = distance from the back bumper, b = distance across the car
    const pt = (a, b) => {
      const along = car.f > 0 ? a : len - a;
      return car.h ? [px + along, py + b] : [px + b, py + along];
    };
    const box = (a0, a1, b0, b1, color, r) => {
      const [x0, y0] = pt(a0, b0), [x1, y1] = pt(a1, b1);
      g.fillStyle = color;
      rrect(g, Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), r);
      g.fill();
    };
    const pad = across * 0.1;
    const glass = 'rgba(38,50,56,.75)';
    box(pad * 0.5, len - pad * 0.2, pad * 1.2, across - pad * 0.4, 'rgba(0,0,0,.3)', across * 0.22);
    box(pad, len - pad, pad, across - pad, CAR_COLORS[car.c % CAR_COLORS.length], across * 0.22);
    if (car.len >= 3) {
      box(pad * 1.6, len * 0.66, pad * 1.6, across - pad * 1.6, 'rgba(255,255,255,.28)', across * 0.06);
      box(len * 0.74, len * 0.82, across * 0.2, across * 0.8, glass, across * 0.06);
    } else {
      box(len * 0.30, len * 0.56, across * 0.22, across * 0.78, 'rgba(255,255,255,.18)', across * 0.1);
      box(len * 0.58, len * 0.72, across * 0.2, across * 0.8, glass, across * 0.08);
      box(len * 0.16, len * 0.27, across * 0.24, across * 0.76, glass, across * 0.08);
    }
    g.fillStyle = '#FFF59D';
    for (const b of [0.27, 0.73]) {
      const [x, y] = pt(len - pad * 1.6, across * b);
      g.beginPath(); g.arc(x, y, across * 0.08, 0, Math.PI * 2); g.fill();
    }
    box(pad * 1.1, pad * 1.9, across * 0.18, across * 0.34, '#B71C1C', 2);
    box(pad * 1.1, pad * 1.9, across * 0.66, across * 0.82, '#B71C1C', 2);
    const [x0, y0] = pt(pad, pad), [x1, y1] = pt(len - pad, across - pad);
    g.strokeStyle = 'rgba(0,0,0,.35)';
    g.lineWidth = Math.max(1, across * 0.025);
    rrect(g, Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), across * 0.22);
    g.stroke();
  }

  function draw() {
    const g = canvas.getContext('2d');
    const c = cell, W = c * w, H = c * h;
    g.fillStyle = '#37474F';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.10)';
    g.lineWidth = 1.5;
    for (let k = 1; k < w; k++) { g.beginPath(); g.moveTo(k * c, 0); g.lineTo(k * c, H); g.stroke(); }
    for (let k = 1; k < h; k++) { g.beginPath(); g.moveTo(0, k * c); g.lineTo(W, k * c); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.06)';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { g.beginPath(); g.arc((x + 0.5) * c, (y + 0.5) * c, c * 0.08, 0, Math.PI * 2); g.fill(); }
    for (const car of allCars) {
      const [x, y] = pos.get(car.id);
      if (x > w + 0.4 || y > h + 0.4 || x < -car.len - 0.4 || y < -car.len - 0.4) continue; // fully outside
      drawCar(g, car, x * c, y * c);
    }
    // yellow kerb: every edge is an exit
    g.strokeStyle = 'rgba(255,202,40,.55)';
    g.lineWidth = c * 0.06;
    g.strokeRect(c * 0.03, c * 0.03, W - c * 0.06, H - c * 0.06);
  }

  const ro = new ResizeObserver(() => layout());
  ro.observe(boardBox);
  window.addEventListener('resize', layout);
  ctx.setSubtitle(`남은 차 ${state.cars.length}대 · 이동 ${state.moves}회`);
  undoBtn.disabled = true;
  resetBtn.disabled = isInitial();
  layout();
  if (state.cars.length === 0) changed();

  return () => {
    disposed = true;
    ro.disconnect();
    window.removeEventListener('resize', layout);
  };
}
