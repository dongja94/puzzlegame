// 프리셀 — web version of the Android FreeCellScreen.
import { toast, setChildren } from '../ui.js';
import * as R from './freecell-rules.js';
import { cardCode, SUITS } from './cards-rules-common.js';
import { setupBoard, cardEl, slotEl, interact, History, button, restore, fanOffsets, suitSymbol, RATIO } from './cards-common.js';

export function mount(root, ctx) {
  const history = new History(restore(ctx.saved, R.validate, ctx.puzzle) || R.fromPuzzle(ctx.puzzle));
  let sel = null; // { t:'tab', col, index } | { t:'cell', i }
  let hint = null; // Set of refs
  let hintTimer = 0;
  let reported = false;
  let size = null;
  let els = {};

  const { board, actions, dispose } = setupBoard(root, (w, h) => { size = { w, h }; render(); });
  const s = () => history.state;
  const parse = (ref) => {
    const [t, a, b] = ref.split(':');
    if (t === 'tab') return { t: 'tab', col: +a, index: +b };
    if (t === 'cell') return { t: 'cell', i: +a };
    return null;
  };
  const selEq = (a, b) => a && b && a.t === b.t && a.col === b.col && a.index === b.index && a.i === b.i;

  function commit(next) {
    if (!next) return false;
    history.push(next);
    sel = null;
    clearHint();
    changed();
    if (!R.won(s()) && !R.hasMoves(s())) toast('더 이상 움직일 수 있는 카드가 없어요. 되돌리기를 해 보세요.', 3000);
    return true;
  }
  function changed() {
    ctx.onSave(s());
    render();
    if (R.won(s()) && !reported) {
      reported = true;
      ctx.onWin(`${s().moves}번 이동으로 모든 카드를 정리했어요.`);
    }
  }
  function clearHint() { hint = null; clearTimeout(hintTimer); }

  function failMove(cur, target) {
    const n = R.picked(s(), cur)?.length || 0;
    const max = R.maxMovable(s(), !s().tableau[target].length);
    if (n > max) toast(`지금은 최대 ${max}장까지 옮길 수 있어요`);
  }

  function tapTab(col, idx) {
    const target = { t: 'tab', col, index: idx };
    const st = s();
    if (!sel) { if (R.picked(st, target)) sel = target; return render(); }
    if (selEq(sel, target)) { if (!commit(R.autoMove(st, sel))) { sel = null; render(); } return; }
    const cur = sel;
    if (!commit(R.toTableau(st, cur, col))) {
      failMove(cur, col);
      sel = R.picked(st, target) ? target : null;
      render();
    }
  }

  function tapCell(i) {
    const st = s();
    const target = { t: 'cell', i };
    if (!sel) { if (st.cells[i] != null) sel = target; return render(); }
    if (selEq(sel, target)) { if (!commit(R.autoMove(st, sel))) { sel = null; render(); } return; }
    if (!commit(R.toCell(st, sel, i))) { sel = st.cells[i] != null ? target : null; render(); }
  }

  function tap(ref) {
    const [t, a, b] = ref.split(':');
    const st = s();
    if (t === 'tab') return tapTab(+a, +b);
    if (t === 'cell') return tapCell(+a);
    if (t === 'col') {
      const c = +a;
      if (sel && !st.tableau[c].length) {
        const cur = sel;
        if (!commit(R.toTableau(st, cur, c))) { failMove(cur, c); sel = null; render(); }
      }
      return;
    }
    if (t === 'found' && sel) { if (!commit(R.toFoundation(st, sel))) { sel = null; render(); } }
  }

  function dropResult(src, to) {
    const [t, a] = to.split(':');
    const st = s();
    if (t === 'tab' || t === 'col') {
      const r = R.toTableau(st, src, +a);
      if (!r) failMove(src, +a);
      return r;
    }
    if (t === 'cell') return R.toCell(st, src, +a);
    if (t === 'found') {
      const one = R.picked(st, src);
      if (one && one.length === 1 && SUITS.indexOf(one[0][0]) === +a) return R.toFoundation(st, src);
    }
    return null;
  }

  const stopInteract = interact(board, {
    tap,
    drag: (ref) => {
      const src = parse(ref);
      if (!src || !R.picked(s(), src)) return null;
      return src.t === 'tab' ? els[`col${src.col}`].slice(src.index) : [els[ref]];
    },
    dragStart: () => { sel = null; clearHint(); board.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); },
    drop: (from, to) => commit(dropResult(parse(from), to)),
  });

  function showHint() {
    sel = null;
    clearHint();
    const h = R.hint(s());
    if (!h) { toast('움직일 수 있는 카드가 없어요'); return render(); }
    const st = s();
    hint = new Set();
    if (h.from.t === 'cell') hint.add(`cell:${h.from.i}`);
    else for (let i = h.from.index; i < st.tableau[h.from.col].length; i++) hint.add(`tab:${h.from.col}:${i}`);
    if (h.to === 'found') hint.add(`found:${SUITS.indexOf(R.picked(st, h.from)[0][0])}`);
    else if (h.to === 'cell') hint.add(`cell:${st.cells.findIndex((c) => c == null)}`);
    else hint.add(st.tableau[h.to].length ? `tab:${h.to}:${st.tableau[h.to].length - 1}` : `col:${h.to}`);
    hintTimer = setTimeout(() => { hint = null; render(); }, 1600);
    render();
  }

  function render() {
    const st = s();
    ctx.setSubtitle(`프리셀 ${st.cells.length}칸 · 이동 ${st.moves}`);
    setChildren(actions, 
      button('되돌리기', () => { history.undo(); sel = null; clearHint(); ctx.onSave(s()); render(); }, { disabled: !history.canUndo }),
      button('처음부터', () => { history.reset(R.fromPuzzle(ctx.puzzle)); sel = null; clearHint(); ctx.onSave(s()); render(); }, { disabled: !history.canUndo }),
      button('힌트', showHint),
    );
    if (!size) return;

    const { w: W, h: H } = size;
    const pad = 6;
    const cw = Math.min((W - pad * 2) / (8 + 7 * 0.07), (H - pad * 2) / (RATIO * 3.6), 110);
    const gap = cw * 0.07, ch = cw * RATIO;
    const ox = (W - (8 * cw + 7 * gap)) / 2;
    const colX = (c) => ox + c * (cw + gap);
    const isHint = (r) => hint?.has(r);
    const nodes = [];
    els = {};

    for (let i = 0; i < st.cells.length; i++) {
      const ref = `cell:${i}`;
      const c = st.cells[i];
      if (c) {
        const n = cardEl(c, colX(i), pad, cw, { ref, sel: sel?.t === 'cell' && sel.i === i, hint: isHint(ref), z: 2 });
        els[ref] = n;
        nodes.push(n);
      } else nodes.push(slotEl(colX(i), pad, cw, '', { ref, sel: isHint(ref) }));
    }
    for (let su = 0; su < 4; su++) {
      const r = st.found[su];
      const ref = `found:${su}`;
      const x = colX(4 + su);
      if (r > 0) nodes.push(cardEl(cardCode(su, r), x, pad, cw, { ref, hint: isHint(ref) }));
      else nodes.push(slotEl(x, pad, cw, suitSymbol(SUITS[su]), { ref, sel: isHint(ref) }));
    }

    const top = pad + ch + gap * 3;
    for (let c = 0; c < 8; c++) {
      const col = st.tableau[c];
      els[`col${c}`] = [];
      if (!col.length) { nodes.push(slotEl(colX(c), top, cw, '', { ref: `col:${c}`, sel: isHint(`col:${c}`) })); continue; }
      const ys = fanOffsets(col.map(() => ({ up: true })), cw, H - top - pad);
      const selFrom = sel?.t === 'tab' && sel.col === c ? sel.index : -1;
      col.forEach((card, i) => {
        const ref = `tab:${c}:${i}`;
        const n = cardEl(card, colX(c), top + ys[i], cw, { ref, z: i + 1, sel: selFrom >= 0 && i >= selFrom, hint: isHint(ref) });
        els[`col${c}`].push(n);
        nodes.push(n);
      });
    }
    setChildren(board, ...nodes);
  }

  render();
  ctx.onSave(s());
  return () => { clearTimeout(hintTimer); stopInteract(); dispose(); };
}
