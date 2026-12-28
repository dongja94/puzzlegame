// 스도쿠 (web) — board, number pad, memo, hint, undo and the multi-step simulation mode.
import { el, setChildren } from '../ui.js';
import * as R from './sudoku-rules.js';

const CSS = `
.sd-wrap { flex: 1; display: flex; gap: 14px; align-items: center; justify-content: center; min-height: 0; }
.sd-wrap.portrait { flex-direction: column; gap: 8px; }
.sd-side { display: flex; flex-direction: column; gap: 8px; }
.sd-board { display: grid; grid-template-columns: repeat(9, 1fr); background: #fff; position: relative;
  border: 2.5px solid #333; user-select: none; touch-action: manipulation; }
.sd-cell { position: relative; display: flex; align-items: center; justify-content: center; cursor: pointer;
  border-right: 0.6px solid #bbb; border-bottom: 0.6px solid #bbb; overflow: hidden; }
.sd-cell.br { border-right: 2.5px solid #333; }
.sd-cell.bb { border-bottom: 2.5px solid #333; }
.sd-cell.c8 { border-right: 0; } .sd-cell.r8 { border-bottom: 0; }
.sd-cell.related { background: #EEF3F8; }
.sd-cell.same { background: #C5E1A5; }
.sd-cell.sel { background: #BBDEFB; }
.sd-cell.conflict { background: #FFCDD2; }
.sd-val { font-weight: 500; color: #1565C0; line-height: 1; }
.sd-val.given { font-weight: 700; color: #222; }
.sd-val.wrong { color: var(--card-red); }
.sd-val.sim { font-style: italic; color: #7B1FA2; }
.sd-val.sim.bad { color: var(--card-red); }
.sd-ring { position: absolute; inset: 2px; border: 1.5px solid #7B1FA2; border-radius: 4px; pointer-events: none; }
.sd-ring.bad { border-color: var(--card-red); }
.sd-step { position: absolute; left: 3px; top: 1px; line-height: 1; color: #7B1FA2; }
.sd-step.bad { color: var(--card-red); }
.sd-notes { position: absolute; inset: 1px; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr); }
.sd-note { display: flex; align-items: center; justify-content: center; color: #888; line-height: 1; }
.sd-note.hl { background: #9CCC65; border-radius: 50%; color: #1B3A0A; font-weight: 700; }
.sd-note.struck { color: rgba(198,40,40,.6); text-decoration: line-through; }
.sd-pad { display: grid; gap: 4px; }
.sd-key { background: #fff; border: 1px solid #ccc; border-radius: 10px; cursor: pointer; display: flex; flex-direction: column;
  align-items: center; justify-content: center; color: var(--navy); padding: 0; }
.sd-key b { line-height: 1; }
.sd-key small { color: #888; line-height: 1; margin-top: 2px; }
.sd-key:disabled { background: #e0e0e0; color: #bbb; cursor: default; }
.sd-status { text-align: center; font-size: 13px; color: #7B1FA2; min-height: 18px; }
.sd-status.bad { color: var(--card-red); }
.sd-wrap .actions { margin: 0; }
`;

function injectCss() {
  if (document.getElementById('sd-css')) return;
  document.head.append(el('style', { id: 'sd-css' }, CSS));
}

export function mount(root, ctx) {
  injectCss();
  const { givens, solution } = R.parse(ctx.puzzle);
  let state = R.initialState(givens);
  let seconds = 0;
  if (ctx.saved) {
    try { const d = R.decode(ctx.saved, givens); state = d.state; seconds = d.seconds; } catch { /* fresh start */ }
  }
  const undoStack = [];
  let selected = -1;
  let noteMode = false;
  let simMode = false;
  let simSteps = [];
  let reported = false;

  const push = (next) => { if (next !== state) { undoStack.push(state); state = next; changed(); } };

  // ---- DOM
  const board = el('div', { class: 'sd-board' });
  const cells = [];
  for (let i = 0; i < 81; i++) {
    const r = (i / 9) | 0, c = i % 9;
    const cls = ['sd-cell', c % 3 === 2 && c < 8 ? 'br' : '', r % 3 === 2 && r < 8 ? 'bb' : '', c === 8 ? 'c8' : '', r === 8 ? 'r8' : ''].join(' ');
    const cell = el('div', { class: cls, onclick: () => { selected = i; draw(); } });
    cells.push(cell);
    board.append(cell);
  }
  const keys = [];
  for (let n = 1; n <= 9; n++) {
    const k = el('button', { class: 'sd-key', onclick: () => input(n) }, el('b', {}, String(n)), el('small', {}, ''));
    keys.push(k);
  }
  const pad = el('div', { class: 'sd-pad' }, ...keys);
  const status = el('div', { class: 'sd-status' });
  const actions = el('div', { class: 'actions' });
  const wrap = el('div', { class: 'sd-wrap' });
  root.append(wrap);

  // ---- input
  function input(n) {
    const i = selected;
    if (i < 0 || givens[i] !== 0 || R.solved(state, solution)) return;
    if (simMode) { simSteps = R.simInput(state, givens, simSteps, i, n); draw(); return; }
    if (noteMode) { push(R.toggleNote(state, i, n)); return; }
    push(R.place(state, solution, i, n));
  }
  function erase() {
    if (simMode) { simSteps = R.simErase(simSteps, selected); draw(); return; }
    push(R.erase(state, givens, selected));
  }
  function hint() {
    const h = R.hint(state, givens, solution, selected);
    if (!h) return;
    selected = h.cell;
    push(h.state);
  }
  function undo() { if (undoStack.length) { state = undoStack.pop(); changed(); } }

  function changed() {
    ctx.onSave(R.encode(state, seconds));
    draw();
    if (!reported && R.solved(state, solution)) {
      reported = true;
      clearInterval(timer);
      const t = fmt(seconds);
      ctx.onWin(`${t} 만에 풀었어요.\n실수 ${state.mistakes}회 · 힌트 ${state.hints}회`);
    }
  }

  const fmt = (s) => `${String((s / 60) | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const subtitle = () => ctx.setSubtitle(`${fmt(seconds)} · 실수 ${state.mistakes} · 힌트 ${state.hints}`);
  const timer = setInterval(() => {
    if (document.hidden || R.solved(state, solution)) return;
    seconds++;
    subtitle();
    if (seconds % 15 === 0) ctx.onSave(R.encode(state, seconds));
  }, 1000);

  function btn(text, onclick, { primary = false, disabled = false } = {}) {
    return el('button', { class: 'btn' + (primary ? ' primary' : ''), disabled, onclick }, text);
  }

  // ---- draw
  function draw() {
    const solvedNow = R.solved(state, solution);
    const ev = simMode ? R.simEval(state, simSteps) : { steps: [], values: new Map(), conflicts: new Set(), ok: false };
    const order = new Map(ev.steps.map(([c], k) => [c, k + 1]));
    const selValue = selected < 0 ? 0 : (ev.values.get(selected) ?? state.values[selected]);
    const cellPx = parseFloat(board.dataset.cell || '36');

    for (let i = 0; i < 81; i++) {
      const cell = cells[i];
      const v = state.values[i];
      const sim = ev.values.get(i) || 0;
      const related = selected >= 0 && (R.isPeer(i, selected));
      const same = selValue !== 0 && (v === selValue || sim === selValue);
      const conflict = ev.conflicts.has(i);
      cell.classList.toggle('conflict', conflict);
      cell.classList.toggle('sel', !conflict && i === selected);
      cell.classList.toggle('same', !conflict && i !== selected && same);
      cell.classList.toggle('related', !conflict && i !== selected && !same && related);
      cell.replaceChildren();
      if (sim) {
        const bad = conflict;
        cell.append(
          el('div', { class: 'sd-ring' + (bad ? ' bad' : '') }),
          el('span', { class: 'sd-val sim' + (bad ? ' bad' : ''), style: `font-size:${cellPx * 0.58}px` }, String(sim)),
          el('span', { class: 'sd-step' + (bad ? ' bad' : ''), style: `font-size:${cellPx * 0.2}px` }, String(order.get(i))));
      } else if (v) {
        const cls = givens[i] ? ' given' : (v !== solution[i] ? ' wrong' : '');
        cell.append(el('span', { class: 'sd-val' + cls, style: `font-size:${cellPx * 0.58}px` }, String(v)));
      } else if (state.notes[i]) {
        const struckMask = ev.steps.reduce((m, [c, n]) => (R.isPeer(i, c) ? m | R.bit(n) : m), 0);
        const notes = el('div', { class: 'sd-notes' });
        for (let n = 1; n <= 9; n++) {
          const has = R.hasNote(state.notes[i], n);
          const struck = has && R.hasNote(struckMask, n);
          const hl = has && !struck && n === selValue;
          notes.append(el('div', { class: 'sd-note' + (hl ? ' hl' : '') + (struck ? ' struck' : ''), style: `font-size:${cellPx * 0.24}px` }, has ? String(n) : ''));
        }
        cell.append(notes);
      }
    }

    const cnt = R.counts(state, solution);
    const border = simMode ? '#7B1FA2' : noteMode ? 'var(--gold)' : '#ccc';
    keys.forEach((k, idx) => {
      const n = idx + 1;
      k.disabled = cnt[n] >= 9;
      k.style.borderColor = border;
      k.lastChild.textContent = String(9 - cnt[n]);
    });

    if (simMode) {
      const last = ev.steps[ev.steps.length - 1];
      status.style.display = '';
      status.classList.toggle('bad', ev.conflicts.size > 0);
      status.textContent = !last ? '칸을 고르고 메모 숫자를 눌러 차례로 시험해 보세요'
        : ev.conflicts.size === 0 ? `${ev.steps.length}단계 · ${((last[0] / 9) | 0) + 1}행 ${(last[0] % 9) + 1}열 = ${last[1]} · 규칙상 문제 없음`
          : `${ev.steps.length}단계 · 충돌 ${ev.conflicts.size}곳 · 처음으로 돌아가 다시 해 보세요`;
    } else {
      status.style.display = 'none';
    }

    setChildren(actions, 
      ...(simMode
        ? [btn('되돌리기', () => { simSteps = ev.steps.slice(0, -1); draw(); }, { disabled: !ev.steps.length }),
          btn('처음으로', () => { simSteps = []; draw(); }, { disabled: !ev.steps.length })]
        : [btn('되돌리기', undo, { disabled: !undoStack.length })]),
      btn('지우기', erase),
      btn(noteMode ? '메모 ON' : '메모 OFF', () => { noteMode = !noteMode; if (noteMode) { simMode = false; simSteps = []; } draw(); }, { primary: noteMode }),
      btn(simMode ? '시뮬 ON' : '시뮬 OFF', () => { simMode = !simMode; if (simMode) noteMode = false; else simSteps = []; draw(); }, { primary: simMode }),
      simMode ? btn('적용', () => { const steps = ev.steps; simSteps = []; push(R.applySim(state, solution, steps)); }, { primary: true, disabled: !ev.ok || solvedNow }) : null,
      btn('힌트', hint),
    );
    subtitle();
  }

  // ---- layout
  let lastKey = '';
  function layout() {
    const W = root.clientWidth;
    // the shell grows with its content, so measure against what is left of the window
    const H = Math.max(300, window.innerHeight - root.getBoundingClientRect().top - 24);
    const wide = W > H * 1.1;
    const key = `${wide}:${W}:${H}`;
    if (key === lastKey) return;
    lastKey = key;
    wrap.className = 'sd-wrap' + (wide ? '' : ' portrait');
    let boardPx, keyH;
    if (wide) {
      boardPx = Math.min(H - 10, W * 0.55);
      keyH = Math.max(36, Math.min(56, (H - 160) / 3));
      pad.style.gridTemplateColumns = 'repeat(3, 1fr)';
      const sideW = Math.min(W - boardPx - 20, 360);
      const side = el('div', { class: 'sd-side', style: `width:${sideW}px` }, pad, status, actions);
      wrap.replaceChildren(board, side);
    } else {
      const keyW = (Math.min(W, 560) - 32) / 9;
      keyH = Math.max(40, Math.min(60, keyW / 0.8));
      boardPx = Math.min(W - 4, H - keyH - 120, 640);
      pad.style.gridTemplateColumns = 'repeat(9, 1fr)';
      pad.style.width = `${Math.min(W, 560)}px`;
      wrap.replaceChildren(board, pad, status, actions);
    }
    boardPx = Math.max(220, Math.floor(boardPx / 9) * 9);
    board.style.width = board.style.height = `${boardPx}px`;
    board.dataset.cell = String(boardPx / 9);
    keys.forEach((k) => {
      k.style.height = `${keyH}px`;
      k.firstChild.style.fontSize = `${keyH * 0.45}px`;
      k.lastChild.style.fontSize = `${keyH * 0.18}px`;
    });
    draw();
  }
  const ro = new ResizeObserver(layout);
  ro.observe(root);
  window.addEventListener('resize', layout);

  // ---- keyboard
  function onKey(e) {
    if (document.querySelector('.dim')) return;
    if (e.key >= '1' && e.key <= '9') { input(+e.key); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { erase(); e.preventDefault(); return; }
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (mv) {
      e.preventDefault();
      if (selected < 0) selected = 0;
      else {
        const r = (selected / 9) | 0, c = selected % 9;
        if (mv === -9 && r > 0) selected -= 9;
        if (mv === 9 && r < 8) selected += 9;
        if (mv === -1 && c > 0) selected -= 1;
        if (mv === 1 && c < 8) selected += 1;
      }
      draw();
      return;
    }
    if (e.key === 'n' || e.key === 'N') { noteMode = !noteMode; if (noteMode) { simMode = false; simSteps = []; } draw(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
  }
  window.addEventListener('keydown', onKey);

  layout();
  ctx.onSave(R.encode(state, seconds));

  return () => {
    clearInterval(timer);
    ro.disconnect();
    window.removeEventListener('resize', layout);
    window.removeEventListener('keydown', onKey);
    if (!reported) ctx.onSave(R.encode(state, seconds));
  };
}
