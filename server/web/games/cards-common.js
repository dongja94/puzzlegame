// DOM helpers shared by the card games: card faces, the felt board, tap / drag handling, undo history.
import { el } from '../ui.js';
import { suitOf, rankOf, isRed } from './cards-rules-common.js';

export const RATIO = 1.4; // card height / width
const SYMBOL = { S: '♠\uFE0E', H: '♥\uFE0E', D: '♦\uFE0E', C: '♣\uFE0E' };
export const suitSymbol = (s) => SYMBOL[s];
export const label = (c) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[rankOf(c)] || String(rankOf(c)));

let cssDone = false;
function injectCss() {
  if (cssDone) return;
  cssDone = true;
  document.head.append(el('style', {}, `
.cg-wrap { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.cg-board { flex: 1; position: relative; min-height: 240px; background: var(--felt); border-radius: 14px; overflow: hidden;
  touch-action: none; user-select: none; -webkit-user-select: none; }
.cg-info { color: #fff; text-align: center; font-size: 13px; position: absolute; left: 8px; right: 8px; pointer-events: none; line-height: 1.4; }
.cg-label { position: absolute; color: #fff; font-size: 12px; text-align: center; pointer-events: none; opacity: .9; }
.cg-card { position: absolute; border-radius: 7%/5%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.35);
  cursor: pointer; overflow: hidden; transition: box-shadow .1s, filter .1s; }
.cg-card.red { color: var(--card-red); }
.cg-card.black { color: var(--card-black); }
.cg-card .cr { position: absolute; left: 6%; top: 3%; font-weight: 700; line-height: 1; text-align: center; }
.cg-card .cc { position: absolute; left: 0; right: 0; bottom: 8%; text-align: center; line-height: 1; }
.cg-card.back { background: var(--card-back);
  background-image: repeating-linear-gradient(45deg, rgba(255,255,255,.13) 0 3px, transparent 3px 8px);
  border: 2px solid #fff; }
.cg-card.sel { box-shadow: 0 0 0 3px var(--select), 0 2px 6px rgba(0,0,0,.4); }
.cg-card.hint { box-shadow: 0 0 0 3px var(--hint), 0 2px 6px rgba(0,0,0,.4); }
.cg-card.dim { filter: brightness(.78); }
.cg-slot { position: absolute; border-radius: 7%/5%; border: 2px dashed rgba(255,255,255,.45); color: rgba(255,255,255,.7);
  display: flex; align-items: center; justify-content: center; cursor: pointer; }
.cg-slot.sel, .cg-slot.drop { border-color: var(--select); border-style: solid; }
.cg-ghost { position: fixed; left: 0; top: 0; pointer-events: none; z-index: 500; }
.cg-ghost .cg-card { box-shadow: 0 6px 16px rgba(0,0,0,.45); }
.cg-combo { color: var(--gold); font-weight: 700; }
`));
}

/** Creates the felt board and the button row inside root; calls onResize(w, h) now and whenever the board resizes. */
export function setupBoard(root, onResize) {
  injectCss();
  const board = el('div', { class: 'cg-board' });
  const actions = el('div', { class: 'actions' });
  root.append(el('div', { class: 'cg-wrap' }, board, actions));
  let last = '';
  const ro = new ResizeObserver(() => {
    const w = board.clientWidth, h = board.clientHeight;
    const key = `${w}x${h}`;
    if (w > 0 && h > 0 && key !== last) { last = key; onResize(w, h); }
  });
  ro.observe(board);
  return { board, actions, dispose: () => ro.disconnect() };
}

/** Card face (or back) at x, y with width w. opts: up, sel, hint, dim, ref (data-ref string), z */
export function cardEl(code, x, y, w, opts = {}) {
  const h = w * RATIO;
  const up = opts.up !== false && code;
  const n = el('div', {
    class: 'cg-card ' + (up ? (isRed(code) ? 'red' : 'black') : 'back') +
      (opts.sel ? ' sel' : '') + (opts.hint ? ' hint' : '') + (opts.dim ? ' dim' : ''),
    style: `left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${opts.z ?? 1}`,
  });
  if (opts.ref != null) n.dataset.ref = opts.ref;
  if (up) {
    const s = SYMBOL[suitOf(code)];
    const small = Math.max(9, w * 0.27);
    n.append(
      el('div', { class: 'cr', style: `font-size:${small}px` }, label(code), el('br'), el('span', { style: `font-size:${small * 0.85}px` }, s)),
      el('div', { class: 'cc', style: `font-size:${w * 0.5}px` }, s),
    );
  }
  return n;
}

/** Empty pile outline with an optional placeholder text. */
export function slotEl(x, y, w, text = '', opts = {}) {
  const n = el('div', {
    class: 'cg-slot' + (opts.sel ? ' sel' : ''),
    style: `left:${x}px;top:${y}px;width:${w}px;height:${w * RATIO}px;font-size:${w * 0.4}px`,
  }, text);
  if (opts.ref != null) n.dataset.ref = opts.ref;
  return n;
}

export function labelEl(text, x, y, w) {
  return el('div', { class: 'cg-label', style: `left:${x}px;top:${y}px;width:${w}px` }, text);
}

/**
 * Pointer handling for a board whose interactive elements carry data-ref.
 * handlers.tap(ref) on a click; handlers.drag(ref) → the elements to drag (or null = not draggable);
 * handlers.drop(fromRef, toRef) → true when the move happened. A drag that fails puts the cards back.
 */
export function interact(board, handlers) {
  let start = null; // { ref, x, y, id }
  let drag = null; // { ghost, els, ref }
  const refAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('[data-ref]')?.dataset.ref ?? null;

  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const t = e.target.closest('[data-ref]');
    if (!t || !board.contains(t)) return;
    start = { ref: t.dataset.ref, x: e.clientX, y: e.clientY, id: e.pointerId };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };
  const move = (e) => {
    if (!start || e.pointerId !== start.id) return;
    if (!drag) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      const els = handlers.drag?.(start.ref);
      if (!els || !els.length) { start.noDrag = true; return; }
      const r0 = els[0].getBoundingClientRect();
      const ghost = el('div', { class: 'cg-ghost' });
      for (const n of els) {
        const r = n.getBoundingClientRect();
        const c = n.cloneNode(true);
        c.classList.remove('sel', 'hint');
        Object.assign(c.style, { left: `${r.left - r0.left}px`, top: `${r.top - r0.top}px` });
        ghost.append(c);
        n.style.visibility = 'hidden';
      }
      document.body.append(ghost);
      drag = { ghost, els, ref: start.ref, ox: start.x - r0.left, oy: start.y - r0.top };
      handlers.dragStart?.();
    }
    drag.ghost.style.transform = `translate(${e.clientX - drag.ox}px, ${e.clientY - drag.oy}px)`;
    e.preventDefault();
  };
  const finish = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    start = null;
  };
  const up = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const s = start;
    finish();
    if (drag) {
      const d = drag;
      drag = null;
      d.ghost.remove();
      const to = refAt(e.clientX, e.clientY);
      const ok = to != null && to !== d.ref && handlers.drop(d.ref, to);
      if (!ok) d.els.forEach((n) => { n.style.visibility = ''; });
      return;
    }
    if (s.noDrag && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 24) return;
    handlers.tap(s.ref);
  };
  const cancel = () => {
    if (drag) { drag.ghost.remove(); drag.els.forEach((n) => { n.style.visibility = ''; }); drag = null; }
    finish();
  };
  board.addEventListener('pointerdown', down);
  return () => { board.removeEventListener('pointerdown', down); cancel(); };
}

/** Undo stack over immutable states. */
export class History {
  constructor(state) { this.state = state; this.stack = []; }
  get canUndo() { return this.stack.length > 0; }
  push(next) { this.stack.push(this.state); this.state = next; }
  replace(next) { this.state = next; }
  undo() { if (this.stack.length) this.state = this.stack.pop(); }
  reset(next) { this.stack = []; this.state = next; }
}

/** Button in the action row. */
export function button(text, onclick, { primary = false, disabled = false } = {}) {
  return el('button', { class: 'btn' + (primary ? ' primary' : ''), onclick, disabled }, text);
}

/** Restores a saved state through validate(), or null when it does not fit this puzzle. */
export function restore(saved, validate, puzzle) {
  if (!saved) return null;
  try { return validate(JSON.parse(JSON.stringify(saved)), puzzle); } catch (e) { console.warn('save ignored:', e.message); return null; }
}

/**
 * Vertical offsets for a fanned pile so it fits in maxH: face-down cards step less than face-up ones.
 * cards: [{up}] ; returns y offsets.
 */
export function fanOffsets(cards, w, maxH) {
  const h = w * RATIO;
  let down = h * 0.14, up = h * 0.3;
  const need = (d, u) => cards.slice(0, -1).reduce((t, c) => t + (c.up ? u : d), 0) + h;
  const total = need(down, up);
  if (cards.length > 1 && total > maxH) {
    const k = Math.max(0.1, (maxH - h) / (total - h));
    down *= k; up *= k;
  }
  const ys = [];
  let y = 0;
  for (const c of cards) { ys.push(y); y += c.up ? up : down; }
  return ys;
}
