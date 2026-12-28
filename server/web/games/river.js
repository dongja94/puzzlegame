// 강 건너기 (web) — tap people to board, 출발, undo / restart, hint (optimal next move), '불가능해요!' for trap puzzles.
import { el, toast, dialog } from '../ui.js';
import * as M from './river-model.js';

const CSS = `
.rv-wrap { flex: 1; display: flex; flex-direction: column; min-height: 0; gap: 8px; }
.rv-rules { background: #fff; border-radius: 12px; padding: 8px 12px; font-size: 13px; line-height: 1.5; max-height: 30vh; overflow: auto; }
.rv-rules b { display: block; margin-bottom: 2px; }
.rv-rules div { color: #555; font-size: 12.5px; }
.rv-board { flex: 1; display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; min-height: 300px; }
.rv-bank { padding: 6px 10px 10px; min-height: 96px; }
.rv-bank.far { background: #8BC34A; }
.rv-bank.near { background: #C5A572; }
.rv-bank h3 { margin: 0 0 4px; font-size: 12px; color: #33421F; }
.rv-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.rv-chip { background: #fff; border: 1px solid rgba(0,0,0,.2); border-radius: 12px; padding: 2px 6px; min-width: 54px; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; font-size: 11px; color: #222; user-select: none; }
.rv-chip .e { font-size: 26px; line-height: 1.25; }
.rv-chip.norow { color: #777; }
.rv-chip.hint { border: 3px solid var(--hint); }
.rv-chip.ghost { visibility: hidden; }
.rv-river { flex: 1; position: relative; min-height: 120px; background: linear-gradient(#4FC3F7, #0288D1, #4FC3F7); }
.rv-river.bridge { background: linear-gradient(#263238, #37474F, #263238); }
.rv-river.bridge::before { content: ''; position: absolute; left: 25%; right: 25%; top: 0; bottom: 0; background: rgba(141,110,99,.4); }
.rv-boat { position: absolute; left: 9%; right: 9%; height: 64px; display: flex; align-items: center; justify-content: center; gap: 6px;
  background: #8D5524; border: 2px solid #5D3A1A; border-radius: 6px 6px 28px 28px; padding: 0 10px; transition: top .45s ease; color: #fff; font-size: 12px; text-align: center; }
.rv-river.bridge .rv-boat { background: #6D4C41; }
.rv-boat .v { font-size: 18px; }
.rv-wrap .actions { margin: 0; }
`;

export function mount(root, ctx) {
  if (!document.getElementById('rv-css')) document.head.append(el('style', { id: 'rv-css' }, CSS));
  const p = M.byId(ctx.stageId);
  if (!p) { root.append(el('div', { class: 'center-msg' }, '문제를 찾을 수 없어요.')); return; }
  const opt = M.optimum(p);
  const best = opt ? (p.isBridge ? opt.cost : opt.moves) : null;
  const unit = p.isBridge ? p.timeUnit : '회';
  const levelLabel = M.LEVELS.find((l) => l.key === p.level).label;
  const showRower = !p.isBridge && p.entities.some((e) => !e.canRow);

  let s = M.initialState();
  const history = [];
  let boat = 0;
  let hint = 0;
  let failed = false;
  let finished = false;
  let showRules = window.innerHeight >= 720;

  const rules = el('div', { class: 'rv-rules' });
  const far = el('div', { class: 'rv-bank far' });
  const near = el('div', { class: 'rv-bank near' });
  const boatEl = el('div', { class: 'rv-boat' });
  const river = el('div', { class: 'rv-river' + (p.isBridge ? ' bridge' : '') }, boatEl);
  const board = el('div', { class: 'rv-board' }, far, river, near);
  const goBtn = el('button', { class: 'btn primary', onclick: () => go() }, p.isBridge ? '🔦 건너기' : '⛵ 출발');
  const undoBtn = el('button', { class: 'btn', onclick: () => undo() }, '되돌리기');
  const restartBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  const actions = el('div', { class: 'actions' }, goBtn, undoBtn, restartBtn,
    el('button', { class: 'btn', onclick: () => showHint() }, '힌트'),
    el('button', { class: 'btn', onclick: () => { showRules = !showRules; draw(); } }, '규칙'),
    el('button', { class: 'btn', onclick: () => impossible() }, '불가능해요!'));
  root.append(el('div', { class: 'rv-wrap' }, rules, board, actions));
  rules.append(el('b', {}, p.story), ...p.rules.map((r) => el('div', {}, `• ${r}`)));

  const onBoatSide = (i) => (((s.mask >> i) & 1) === 1) === s.boatRight;
  const bitCount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

  function toggle(i) {
    if (finished || failed) return;
    const bit = 1 << i;
    if (boat & bit) { boat &= ~bit; draw(); return; }
    if (!onBoatSide(i)) { toast(p.isBridge ? '🔦 손전등이 반대편에 있어요' : '⛵ 배가 반대편에 있어요'); return; }
    if (bitCount(boat) >= p.capacity) { toast(p.isBridge ? `다리에는 ${p.capacity}명까지만 올라가요` : `배에는 ${p.capacity}명(개)까지만 타요`); return; }
    boat |= bit;
    hint = 0;
    draw();
  }

  function go() {
    if (finished || failed || !boat) return;
    const r = M.cross(p, s, boat);
    if (r.error) { toast(r.error); return; }
    history.push(s);
    s = r.next;
    boat = 0;
    hint = 0;
    draw();
    if (r.failure) {
      failed = true;
      setTimeout(() => dialog({
        title: '😱 실패!', body: r.failure, dismissable: false,
        buttons: [{ text: '처음부터', onclick: () => restart() }, { text: '되돌리기', primary: true, onclick: () => undo() }],
      }), 480);
      return;
    }
    if (s.mask === p.full) {
      finished = true;
      const score = p.isBridge ? s.time : s.moves;
      const perfect = best != null && score <= best;
      setTimeout(() => ctx.onWin(
        perfect ? `최소 기록 ${score}${unit} 만에 모두 건넜어요!` : `${score}${unit} 만에 건넜어요.\n최소 기록은 ${best}${unit} 이에요. 다시 도전해 볼까요?`,
        { best: perfect, title: perfect ? '🏆 완벽해요!' : '🎉 성공!' },
      ), 480);
    }
  }

  function undo() {
    if (!history.length || finished) return;
    s = history.pop();
    boat = 0;
    failed = false;
    draw();
  }

  function restart() {
    if (finished) return;
    s = M.initialState();
    history.length = 0;
    boat = 0;
    hint = 0;
    failed = false;
    draw();
  }

  function showHint() {
    if (finished || failed) return;
    if (!opt) { toast('음… 정말 풀 수 있는 퍼즐일까요? 🤔'); return; }
    const sol = M.solve(p, s.mask, s.boatRight);
    if (!sol || (p.timeLimit != null && s.time + sol.cost > p.timeLimit)) { toast('지금 상태로는 성공할 수 없어요. 되돌리기를 해 보세요.'); return; }
    hint = sol.steps[0];
    boat = 0;
    toast('다음: ' + M.members(p, hint).map((e) => e.name).join(', ') + ' 건너기', 3000);
    draw();
  }

  function impossible() {
    if (finished) return;
    if (!opt) {
      finished = true;
      ctx.onWin('맞아요, 이 퍼즐은 어떤 방법으로도 풀 수 없어요. 함정을 간파했네요!', { best: true, title: '🎯 정답!' });
    } else {
      const solvedText = p.isBridge ? `최소 ${best}${p.timeUnit}` : `최소 ${best}회`;
      dialog({ title: '🙅 아니에요', body: `이 퍼즐은 풀 수 있어요! (${solvedText}) 조금 더 생각해 보세요.` });
    }
  }

  function chip(i, { ghost = false, hinted = false } = {}) {
    const e = p.entities[i];
    return el('div', {
      class: 'rv-chip' + (e.canRow ? '' : ' norow') + (ghost ? ' ghost' : '') + (hinted ? ' hint' : ''),
      onclick: ghost ? null : () => toggle(i),
    }, el('span', { class: 'e' }, e.emoji), M.label(e) + (showRower && e.canRow ? ' 🚣' : ''));
  }

  function bank(node, title, onFar) {
    const here = (i) => (((s.mask >> i) & 1) === 1) === onFar && !(boat & (1 << i));
    node.replaceChildren(el('h3', {}, title),
      el('div', { class: 'rv-chips' }, ...p.entities.map((_, i) => chip(i, { ghost: !here(i), hinted: !!(hint & (1 << i)) }))));
  }

  function draw() {
    rules.style.display = showRules ? '' : 'none';
    bank(far, `🏁 ${p.endBank}`, true);
    bank(near, `🚩 ${p.startBank}`, false);
    const inBoat = p.entities.map((_, i) => i).filter((i) => boat & (1 << i));
    if (inBoat.length) {
      const w = M.members(p, boat).reduce((a, e) => a + e.weight, 0);
      const kids = [el('span', { class: 'v' }, p.vehicle), ...inBoat.map((i) => chip(i))];
      if (p.maxWeight != null) kids.push(el('span', {}, `${w}/${p.maxWeight}kg`));
      boatEl.replaceChildren(...kids);
    } else {
      boatEl.replaceChildren(`${p.vehicle} ${p.isBridge ? '건널 사람' : '탈 사람'}을 눌러 태우세요 (최대 ${p.capacity})`);
    }
    // boat at the top of the river when on the far side, at the bottom otherwise
    const travel = Math.max(0, river.clientHeight - 64);
    boatEl.style.top = `${s.boatRight ? 0 : travel}px`;
    goBtn.disabled = !boat || finished || failed;
    undoBtn.disabled = !history.length || finished;
    restartBtn.disabled = !history.length || finished;
    ctx.setSubtitle(`${levelLabel} · ${p.isBridge ? `경과 ${s.time}${p.timeUnit} / 제한 ${p.timeLimit}${p.timeUnit}` : `건넌 횟수 ${s.moves}`}`);
  }

  const ro = new ResizeObserver(() => draw());
  ro.observe(river);
  draw();
  return () => ro.disconnect();
}
