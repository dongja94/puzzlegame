// 트라이픽스 — web version of the Android TriPeaksScreen.
import { el, setChildren } from '../ui.js';
import * as R from './tripeaks-rules.js';
import { setupBoard, cardEl, slotEl, labelEl, interact, History, button, restore, RATIO } from './cards-common.js';

export function mount(root, ctx) {
  const history = new History(restore(ctx.saved, R.validate, ctx.puzzle) || R.fromPuzzle(ctx.puzzle));
  let hint = null; // tableau index, or 'stock'
  let hintTimer = 0;
  let reported = false;
  let size = null;

  const { board, actions, dispose } = setupBoard(root, (w, h) => { size = { w, h }; render(); });
  const s = () => history.state;

  function commit(next) {
    if (!next) return false;
    history.push(next);
    hint = null;
    clearTimeout(hintTimer);
    ctx.onSave(s());
    render();
    if (R.won(s()) && !reported) {
      reported = true;
      ctx.onWin(`세 봉우리를 모두 정복했어요!\n최고 콤보 ${s().bestStreak} · 남은 덱 ${s().stock.length}장`);
    }
    return true;
  }

  const stopInteract = interact(board, {
    tap: (ref) => {
      if (ref === 'stock') commit(R.draw(s()));
      else if (ref.startsWith('t:')) commit(R.play(s(), +ref.slice(2)));
    },
    // dragging an open card onto the waste pile plays it too
    drag: (ref) => (ref.startsWith('t:') && R.play(s(), +ref.slice(2)) ? [board.querySelector(`[data-ref="${ref}"]`)] : null),
    drop: (from, to) => to === 'waste' && commit(R.play(s(), +from.slice(2))),
  });

  function undo() {
    // undo restores the board, but the best combo achieved is kept as a record
    const best = s().bestStreak;
    history.undo();
    if (s().bestStreak < best) history.replace({ ...s(), bestStreak: best });
    hint = null;
    ctx.onSave(s());
    render();
  }

  function render() {
    const st = s();
    ctx.setSubtitle(`${st.wrap ? 'K↔A 연결' : 'K↔A 연결 없음'} · 콤보 ${st.streak} (최고 ${st.bestStreak})`);
    setChildren(actions, 
      button('되돌리기', undo, { disabled: !history.canUndo }),
      button('힌트', () => {
        const p = R.playable(s());
        hint = p.length ? p[0] : s().stock.length ? 'stock' : null;
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => { hint = null; render(); }, 1600);
        render();
      }),
    );
    if (!size) return;

    const { w: W, h: H } = size;
    const cw = Math.min(W / 10.4, (H - 90) / (RATIO * 4.0), 90);
    const ch = cw * RATIO;
    const stepX = cw * 1.02, stepY = ch * 0.5;
    const tw = stepX * 9 + cw;
    const ox = (W - tw) / 2, oy = 10;
    const nodes = [];

    for (let i = 0; i < 28; i++) {
      const card = st.tableau[i];
      if (card == null) continue;
      const [x, row] = R.position(i);
      nodes.push(cardEl(card, ox + stepX * x, oy + stepY * row, cw, { up: R.isOpen(st, i), ref: `t:${i}`, hint: hint === i, z: row + 1 }));
    }

    const bw = cw * 1.4, bh = bw * RATIO;
    const by = oy + stepY * 3 + ch + 22;
    const n = Math.min(st.stock.length, 12);
    const stockW = bw + bw * 0.06 * Math.max(n - 1, 0);
    const sx = W / 2 - 14 - stockW, wx = W / 2 + 14;
    if (!n) nodes.push(slotEl(sx, by, bw, '✕'));
    for (let k = 0; k < n; k++) {
      nodes.push(cardEl(st.stock[k], sx + bw * 0.06 * k, by, bw, { up: false, ref: 'stock', z: k + 1, hint: hint === 'stock' && k === n - 1 }));
    }
    nodes.push(labelEl(`덱 ${st.stock.length}`, sx, by + bh + 2, stockW));
    const top = st.waste[st.waste.length - 1];
    if (top) {
      const w = cardEl(top, wx, by, bw, {});
      w.dataset.ref = 'waste';
      nodes.push(w);
    }
    nodes.push(labelEl('버림', wx, by + bh + 2, bw));

    const infoY = Math.min(by + bh + 22, H - 44);
    if (R.stuck(st)) {
      nodes.push(el('div', { class: 'cg-info', style: `top:${infoY}px` }, '덱이 비었고 더 이상 놓을 카드가 없어요.', el('br'), '되돌리기로 다른 길을 찾아보세요.'));
    } else if (st.streak >= 3) {
      nodes.push(el('div', { class: 'cg-info cg-combo', style: `top:${infoY}px;font-size:18px` }, `🔥 ${st.streak} 콤보!`));
    }
    setChildren(board, ...nodes);
  }

  render();
  ctx.onSave(s());
  return () => { clearTimeout(hintTimer); stopInteract(); dispose(); };
}
