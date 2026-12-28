// 클론다이크 — web version of the Android KlondikeScreen.
import { toast, setChildren } from '../ui.js';
import * as R from './klondike-rules.js';
import { cardCode, SUITS } from './cards-rules-common.js';
import { setupBoard, cardEl, slotEl, interact, History, button, restore, fanOffsets, suitSymbol, RATIO } from './cards-common.js';

export function mount(root, ctx) {
  const history = new History(restore(ctx.saved, R.validate, ctx.puzzle) || R.fromPuzzle(ctx.puzzle));
  let sel = null; // selection (see klondike-rules.js)
  let hint = null; // { refs: Set } shown for a moment
  let hintTimer = 0, autoTimer = 0;
  let reported = false;
  let size = null;
  let els = {}; // ref → element(s) of the last render

  const { board, actions, dispose } = setupBoard(root, (w, h) => { size = { w, h }; render(); });

  const s = () => history.state;
  const selEq = (a, b) => a && b && a.t === b.t && a.col === b.col && a.index === b.index && a.suit === b.suit;
  const parse = (ref) => {
    const [t, a, b] = ref.split(':');
    if (t === 'tab') return { t: 'tab', col: +a, index: +b };
    if (t === 'waste') return { t: 'waste' };
    if (t === 'found') return { t: 'found', suit: +a };
    return null;
  };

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
      ctx.onWin(`${s().moves}번 이동으로 모든 카드를 정리했어요.`);
    }
  }
  function clearHint() { hint = null; clearTimeout(hintTimer); }

  function tapTarget(target) {
    const st = s();
    if (!sel) {
      if (R.picked(st, target)) sel = target;
      return render();
    }
    if (selEq(sel, target)) {
      if (!commit(R.autoMove(st, sel))) { sel = null; render(); }
      return;
    }
    let moved = false;
    if (target.t === 'tab') moved = commit(R.toTableau(st, sel, target.col));
    else if (target.t === 'found') moved = commit(R.toFoundation(st, sel));
    if (!moved) { sel = R.picked(st, target) ? target : null; render(); }
  }

  function tap(ref) {
    if (autoTimer) return;
    const st = s();
    if (ref === 'stock') { sel = null; if (!commit(R.draw(st))) render(); return; }
    if (ref.startsWith('col:')) {
      const c = +ref.slice(4);
      if (sel && !st.tableau[c].length) { if (!commit(R.toTableau(st, sel, c))) { sel = null; render(); } }
      return;
    }
    const t = parse(ref);
    if (!t) return;
    if (t.t === 'tab' && !st.tableau[t.col][t.index]?.up) return;
    tapTarget(t);
  }

  function dropResult(src, to) {
    const st = s();
    if (to.startsWith('tab:') || to.startsWith('col:')) return R.toTableau(st, src, +to.split(':')[1]);
    if (to.startsWith('found:')) {
      const one = R.picked(st, src);
      if (one && one.length === 1 && SUITS.indexOf(one[0][0]) === +to.slice(6)) return R.toFoundation(st, src);
    }
    return null;
  }

  const stopInteract = interact(board, {
    tap,
    drag: (ref) => {
      if (autoTimer) return null;
      const src = parse(ref);
      if (!src || !R.picked(s(), src)) return null;
      if (src.t === 'tab') return els[`col${src.col}`].slice(src.index);
      return [els[ref]];
    },
    dragStart: () => { sel = null; clearHint(); board.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel')); },
    drop: (from, to) => commit(dropResult(parse(from), to)),
  });

  function autoComplete() {
    if (autoTimer || !R.canAutoComplete(s())) return;
    history.push(s());
    sel = null;
    const step = () => {
      const next = R.autoStep(s());
      if (!next) { autoTimer = 0; changed(); return; }
      history.replace(next);
      render();
      autoTimer = setTimeout(step, 70);
    };
    autoTimer = setTimeout(step, 0);
  }

  function showHint() {
    const h = R.hint(s());
    sel = null;
    clearHint();
    if (!h) { toast('더 이상 움직일 수 있는 카드가 없어요'); return render(); }
    const refs = new Set();
    if (h.draw) refs.add('stock');
    else {
      const st = s();
      if (h.from.t === 'waste') refs.add('waste');
      else for (let i = h.from.index; i < st.tableau[h.from.col].length; i++) refs.add(`tab:${h.from.col}:${i}`);
      if (h.to === 'found') {
        const c = R.picked(st, h.from)[0];
        refs.add(`found:${SUITS.indexOf(c[0])}`);
      } else {
        const col = st.tableau[h.to];
        refs.add(col.length ? `tab:${h.to}:${col.length - 1}` : `col:${h.to}`);
      }
    }
    hint = { refs };
    hintTimer = setTimeout(() => { hint = null; render(); }, 1600);
    render();
  }

  function render() {
    const st = s();
    const pass = st.maxPasses === 0 ? '' : ` · 덱 ${st.pass + 1}/${st.maxPasses}회차`;
    ctx.setSubtitle(`${st.drawCount}장씩 넘기기 · 이동 ${st.moves}${pass}`);

    setChildren(actions, 
      button('되돌리기', () => { if (autoTimer) return; history.undo(); sel = null; clearHint(); ctx.onSave(s()); render(); }, { disabled: !history.canUndo || !!autoTimer }),
      button('힌트', showHint, { disabled: !!autoTimer }),
      R.canAutoComplete(st) ? button('자동 완성', autoComplete, { primary: true, disabled: !!autoTimer }) : null,
    );
    if (!size) return;

    const { w: W, h: H } = size;
    const pad = 8;
    let cw = Math.min((W - pad * 2) / (7 + 6 * 0.08), (H - pad * 2) / (RATIO * 3.4), 120);
    const gap = cw * 0.08, ch = cw * RATIO;
    const ox = (W - (7 * cw + 6 * gap)) / 2;
    const colX = (c) => ox + c * (cw + gap);
    const isHint = (ref) => hint?.refs.has(ref);
    const nodes = [];
    els = {};

    // stock
    const canDraw = R.canDraw(st);
    if (st.stock.length) nodes.push(cardEl(st.stock[st.stock.length - 1], colX(0), pad, cw, { up: false, ref: 'stock', hint: isHint('stock') }));
    else {
      const n = slotEl(colX(0), pad, cw, canDraw ? '↻' : '✕', { ref: 'stock' });
      if (isHint('stock')) n.classList.add('sel');
      nodes.push(n);
    }
    // waste (fanned when drawing three)
    const fan = st.drawCount === 3;
    const shown = st.waste.slice(fan ? -3 : -2);
    if (!shown.length) nodes.push(slotEl(colX(1), pad, cw, ''));
    shown.forEach((c, i) => {
      const top = i === shown.length - 1;
      const n = cardEl(c, colX(1) + (fan ? cw * 0.38 * i : 0), pad, cw, {
        ref: top ? 'waste' : null, sel: top && sel?.t === 'waste', hint: top && isHint('waste'), z: 2 + i,
      });
      if (top) els.waste = n;
      nodes.push(n);
    });
    // foundations
    for (let su = 0; su < 4; su++) {
      const r = st.found[su];
      const x = colX(3 + su);
      const ref = `found:${su}`;
      if (r > 1) nodes.push(cardEl(cardCode(su, r - 1), x, pad, cw, { z: 1 }));
      if (r > 0) {
        const n = cardEl(cardCode(su, r), x, pad, cw, { ref, sel: sel?.t === 'found' && sel.suit === su, hint: isHint(ref), z: 2 });
        els[ref] = n;
        nodes.push(n);
      } else {
        const n = slotEl(x, pad, cw, suitSymbol(SUITS[su]), { ref });
        if (isHint(ref)) n.classList.add('sel');
        nodes.push(n);
      }
    }
    // tableau
    const top = pad + ch + gap * 2.5;
    for (let c = 0; c < 7; c++) {
      const col = st.tableau[c];
      els[`col${c}`] = [];
      if (!col.length) {
        const n = slotEl(colX(c), top, cw, '', { ref: `col:${c}`, sel: isHint(`col:${c}`) });
        nodes.push(n);
        continue;
      }
      const ys = fanOffsets(col, cw, H - top - pad);
      const selFrom = sel?.t === 'tab' && sel.col === c ? sel.index : -1;
      col.forEach((x, i) => {
        const ref = `tab:${c}:${i}`;
        const n = cardEl(x.c, colX(c), top + ys[i], cw, { up: x.up, ref, sel: selFrom >= 0 && i >= selFrom, hint: isHint(ref), z: i + 1 });
        els[`col${c}`].push(n);
        nodes.push(n);
      });
    }
    setChildren(board, ...nodes);
  }

  render();
  ctx.onSave(s());
  return () => { clearTimeout(hintTimer); clearTimeout(autoTimer); stopInteract(); dispose(); };
}
