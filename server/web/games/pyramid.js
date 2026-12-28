// 피라미드 — web version of the Android PyramidScreen.
import { el, setChildren } from '../ui.js';
import * as R from './pyramid-rules.js';
import { rankOf } from './cards-rules-common.js';
import { setupBoard, cardEl, slotEl, labelEl, interact, History, button, restore, RATIO } from './cards-common.js';

const { WASTE } = R;

export function mount(root, ctx) {
  const history = new History(restore(ctx.saved, R.validate, ctx.puzzle) || R.fromPuzzle(ctx.puzzle));
  let sel = null; // pyramid index or WASTE
  let hint = [];
  let hintTimer = 0;
  let reported = false;
  let size = null;
  let els = {};

  const { board, actions, dispose } = setupBoard(root, (w, h) => { size = { w, h }; render(); });
  const s = () => history.state;
  const refOf = (r) => (r === WASTE ? 'waste' : `p:${r}`);
  const parse = (ref) => (ref === 'waste' ? WASTE : ref.startsWith('p:') ? +ref.slice(2) : null);

  function commit(next) {
    if (!next) return false;
    history.push(next);
    sel = null;
    hint = [];
    clearTimeout(hintTimer);
    ctx.onSave(s());
    render();
    if (R.won(s()) && !reported) {
      reported = true;
      ctx.onWin(`피라미드를 모두 치웠어요! (${s().moves}번 이동)`);
    }
    return true;
  }

  function tapRef(r) {
    const st = s();
    const card = R.cardAt(st, r);
    if (card == null || (r !== WASTE && !R.isOpen(st, r))) return;
    if (rankOf(card) === 13) { commit(R.remove(st, [r])); return; }
    if (sel == null) sel = r;
    else if (sel === r) sel = null;
    else if (rankOf(R.cardAt(st, sel) || 'S0') + rankOf(card) === 13) { commit(R.remove(st, [sel, r])); return; }
    else sel = r;
    render();
  }

  function tap(ref) {
    if (ref === 'stock') { sel = null; if (!commit(R.draw(s()))) render(); return; }
    const r = parse(ref);
    if (r != null) tapRef(r);
  }

  const stopInteract = interact(board, {
    tap,
    drag: (ref) => {
      const r = parse(ref);
      if (r == null || !R.usable(s(), r) || rankOf(R.cardAt(s(), r)) === 13) return null;
      return [els[ref]];
    },
    dragStart: () => { sel = null; hint = []; board.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); },
    drop: (from, to) => {
      const a = parse(from), b = parse(to);
      if (a == null || b == null) return false;
      return commit(R.remove(s(), [a, b]));
    },
  });

  function render() {
    const st = s();
    const passText = st.maxPasses === 0 ? '덱 무제한' : `덱 ${st.pass + 1}/${st.maxPasses}회차`;
    ctx.setSubtitle(`${passText} · 남은 카드 ${st.pyramid.filter((c) => c != null).length}`);
    setChildren(actions, 
      button('되돌리기', () => { history.undo(); sel = null; hint = []; ctx.onSave(s()); render(); }, { disabled: !history.canUndo }),
      button('힌트', () => {
        sel = null;
        hint = R.findMove(s()) || [];
        clearTimeout(hintTimer);
        if (!hint.length && R.draw(s())) hint = ['stock'];
        hintTimer = setTimeout(() => { hint = []; render(); }, 1600);
        render();
      }),
    );
    if (!size) return;

    const { w: W, h: H } = size;
    const cw = Math.min(W / 7.4, (H - 70) / (RATIO * 5.35), 100);
    const ch = cw * RATIO;
    const stepX = cw * 1.05, stepY = ch * 0.5;
    const pw = stepX * 6 + cw;
    const ox = (W - pw) / 2, oy = 8;
    const nodes = [];
    els = {};

    for (let i = 0; i < 28; i++) {
      const card = st.pyramid[i];
      if (card == null) continue;
      const r = R.rowOf(i), c = i - (r * (r + 1)) / 2;
      const open = R.isOpen(st, i);
      const ref = `p:${i}`;
      const n = cardEl(card, ox + (stepX * (6 - r)) / 2 + stepX * c, oy + stepY * r, cw, {
        ref, sel: sel === i, hint: hint.includes(i), dim: !open, z: r + 1,
      });
      els[ref] = n;
      nodes.push(n);
    }

    const bw = cw * 1.15, bh = bw * RATIO;
    const by = oy + stepY * 6 + ch + 16;
    const sx = W / 2 - bw - 10, wx = W / 2 + 10;
    if (st.stock.length) nodes.push(cardEl(st.stock[st.stock.length - 1], sx, by, bw, { up: false, ref: 'stock', hint: hint.includes('stock') }));
    else nodes.push(slotEl(sx, by, bw, R.canRedeal(st) ? '↻' : '✕', { ref: 'stock', sel: hint.includes('stock') }));
    nodes.push(labelEl(`덱 ${st.stock.length}`, sx, by + bh + 2, bw));
    const under = st.waste[st.waste.length - 2];
    const top = st.waste[st.waste.length - 1];
    if (under) nodes.push(cardEl(under, wx, by, bw, { z: 1 }));
    if (top) {
      const n = cardEl(top, wx, by, bw, { ref: 'waste', sel: sel === WASTE, hint: hint.includes(WASTE), z: 2 });
      els.waste = n;
      nodes.push(n);
    } else if (!under) nodes.push(slotEl(wx, by, bw, ''));
    nodes.push(labelEl(`버림 ${st.waste.length}`, wx, by + bh + 2, bw));

    const info = R.stuck(st) ? '더 이상 치울 수 있는 카드가 없어요. 되돌리기를 해 보세요.'
      : sel != null ? '합이 13이 되는 카드를 하나 더 고르세요'
        : '합이 13인 두 장을 고르거나 끌어서 겹치세요 · A=1 · J=11 · Q=12 · K=13 (K는 혼자 치워요)';
    nodes.push(el('div', { class: 'cg-info', style: `top:${Math.min(by + bh + 22, H - 40)}px` }, info));
    setChildren(board, ...nodes);
  }

  render();
  ctx.onSave(s());
  return () => { clearTimeout(hintTimer); stopInteract(); dispose(); };
}
