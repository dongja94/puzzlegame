// 스파이더 — web version of the Android SpiderScreen.
import { toast, setChildren } from '../ui.js';
import * as R from './spider-rules.js';
import { setupBoard, cardEl, slotEl, interact, History, button, restore, fanOffsets, RATIO } from './cards-common.js';

export function mount(root, ctx) {
  const history = new History(restore(ctx.saved, R.validate, ctx.puzzle) || R.fromPuzzle(ctx.puzzle));
  const suits = ctx.puzzle.suits || 1;
  let sel = null; // { col, index }
  let hint = null; // { from, index, to }
  let hintTimer = 0;
  let reported = false;
  let size = null;
  let cols = []; // card elements per column

  const { board, actions, dispose } = setupBoard(root, (w, h) => { size = { w, h }; render(); });
  const s = () => history.state;

  function commit(next) {
    if (!next) return false;
    history.push(next);
    sel = null;
    clearHint();
    changed();
    return true;
  }
  function changed() {
    ctx.onSave(s());
    render();
    if (R.won(s()) && !reported) {
      reported = true;
      ctx.onWin(`${s().moves}번 이동으로 8묶음을 모두 완성했어요.`);
    }
  }
  function clearHint() { hint = null; clearTimeout(hintTimer); }

  function tapCard(col, idx) {
    const st = s();
    if (!sel) {
      if (R.isRun(st.tableau[col], idx)) sel = { col, index: idx };
      return render();
    }
    if (sel.col === col) {
      if (sel.index === idx) { if (!commit(R.autoMove(st, col, idx))) { sel = null; render(); } }
      else { sel = R.isRun(st.tableau[col], idx) ? { col, index: idx } : null; render(); }
      return;
    }
    if (!commit(R.move(st, sel.col, sel.index, col))) {
      sel = R.isRun(st.tableau[col], idx) ? { col, index: idx } : null;
      render();
    }
  }

  function deal() {
    sel = null;
    if (!commit(R.deal(s()))) {
      toast(s().stock.length ? '빈 줄이 있으면 카드를 나눌 수 없어요' : '나눌 카드가 없어요');
      render();
    }
  }

  function tap(ref) {
    if (ref === 'stock') return deal();
    const [t, a, b] = ref.split(':');
    if (t === 'tab') return tapCard(+a, +b);
    if (t === 'col') {
      const c = +a;
      if (sel && !s().tableau[c].length) { if (!commit(R.move(s(), sel.col, sel.index, c))) { sel = null; render(); } }
    }
  }

  const stopInteract = interact(board, {
    tap,
    drag: (ref) => {
      const [t, a, b] = ref.split(':');
      if (t !== 'tab' || !R.isRun(s().tableau[+a], +b)) return null;
      return cols[+a].slice(+b);
    },
    dragStart: () => { sel = null; clearHint(); board.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); },
    drop: (from, to) => {
      const [, a, b] = from.split(':');
      const [tt, c] = to.split(':');
      if (tt !== 'tab' && tt !== 'col') return false;
      return commit(R.move(s(), +a, +b, +c));
    },
  });

  function showHint() {
    sel = null;
    clearHint();
    hint = R.hint(s());
    if (!hint) toast(s().stock.length ? '덱에서 카드를 나눠 보세요' : '더 이상 움직일 수 있는 카드가 없어요');
    else hintTimer = setTimeout(() => { hint = null; render(); }, 1600);
    render();
  }

  function render() {
    const st = s();
    ctx.setSubtitle(`${suits}무늬 · 완성 ${st.completed.length}/8 · 이동 ${st.moves}`);
    setChildren(actions, 
      button('되돌리기', () => { history.undo(); sel = null; clearHint(); ctx.onSave(s()); render(); }, { disabled: !history.canUndo }),
      button('힌트', showHint),
      button(`카드 나누기 (${Math.floor(st.stock.length / 10)})`, deal, { disabled: !st.stock.length }),
    );
    if (!size) return;

    const { w: W, h: H } = size;
    const pad = 6;
    const cw = Math.min((W - pad * 2) / (10 + 9 * 0.06), (H - pad * 2) / (RATIO * 3.6), 105);
    const gap = cw * 0.06, ch = cw * RATIO;
    const ox = (W - (10 * cw + 9 * gap)) / 2;
    const colX = (c) => ox + c * (cw + gap);
    const nodes = [];

    // completed suits (left)
    st.completed.forEach((su, i) => nodes.push(cardEl(su + '13', ox + cw * 0.35 * i, pad, cw, { z: i + 1 })));
    // stock: one back per remaining deal (right)
    const deals = Math.floor(st.stock.length / 10) + (st.stock.length % 10 ? 1 : 0);
    const stockW = cw + cw * 0.25 * (Math.max(deals, 1) - 1);
    const sx = ox + 10 * cw + 9 * gap - stockW;
    if (!deals) nodes.push(slotEl(sx, pad, cw, '✕', { ref: 'stock' }));
    for (let d = 0; d < deals; d++) nodes.push(cardEl(st.stock[0], sx + cw * 0.25 * d, pad, cw, { up: false, ref: 'stock', z: d + 1, hint: false }));

    const top = pad + ch + gap * 3;
    cols = [];
    for (let c = 0; c < 10; c++) {
      const col = st.tableau[c];
      cols[c] = [];
      if (!col.length) {
        nodes.push(slotEl(colX(c), top, cw, '', { ref: `col:${c}`, sel: hint?.to === c }));
        continue;
      }
      const ys = fanOffsets(col, cw, H - top - pad);
      const selFrom = sel?.col === c ? sel.index : -1;
      const hintFrom = hint?.from === c ? hint.index : -1;
      col.forEach((x, i) => {
        const n = cardEl(x.c, colX(c), top + ys[i], cw, {
          up: x.up, ref: `tab:${c}:${i}`, z: i + 1,
          sel: selFrom >= 0 && i >= selFrom,
          hint: (hintFrom >= 0 && i >= hintFrom) || (hint?.to === c && i === col.length - 1),
        });
        cols[c].push(n);
        nodes.push(n);
      });
    }
    setChildren(board, ...nodes);
  }

  render();
  ctx.onSave(s());
  return () => { clearTimeout(hintTimer); stopInteract(); dispose(); };
}
