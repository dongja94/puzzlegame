// 천칭 저울 (web) — put coins on the pans, weigh (adversarial scale), answer when certain.
import { el, toast, dialog } from '../ui.js';
import * as B from './balance-model.js';

const CSS = `
.bl-wrap { flex: 1; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.bl-rules { background: #fff; border-radius: 12px; padding: 8px 12px; font-size: 13px; line-height: 1.5; max-height: 28vh; overflow: auto; }
.bl-rules b { display: block; margin-bottom: 2px; }
.bl-rules div { color: #555; font-size: 12.5px; }
.bl-main { background: #F7F0E1; border-radius: 14px; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
.bl-main.side { flex-direction: row; align-items: flex-start; }
.bl-main.side > * { flex: 1; min-width: 0; }
.bl-scale { position: relative; height: 250px; }
.bl-stand { position: absolute; left: calc(50% - 6px); top: 40px; width: 12px; bottom: 22px; background: #7A5512; }
.bl-foot { position: absolute; left: 36%; right: 36%; bottom: 6px; height: 18px; background: #7A5512; border-radius: 8px; }
.bl-beam { position: absolute; height: 9px; border-radius: 5px; background: #B8862B; transform-origin: 50% 50%; transition: transform .6s cubic-bezier(.3,1.6,.5,1); }
.bl-pivot { position: absolute; width: 18px; height: 18px; border-radius: 50%; background: #7A5512; left: calc(50% - 9px); top: 31px; }
.bl-pan { position: absolute; display: flex; flex-direction: column; align-items: center; transition: top .6s cubic-bezier(.3,1.6,.5,1); }
.bl-pan .coins { display: flex; flex-wrap: wrap-reverse; justify-content: center; align-content: flex-start; gap: 3px; padding: 0 6px; height: 110px; width: 100%; align-items: flex-end; border-radius: 12px; }
.bl-pan .dish { width: 100%; height: 16px; background: #B8862B; border-radius: 0 0 60px 60px; border-top: 3px solid #7A5512; }
.bl-coin { border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; color: #4E3500; cursor: pointer; user-select: none;
  background: radial-gradient(#FFE9A6, #E0A526); border: 1.5px solid #9C6B00; flex: none; }
.bl-coin.ref { background: radial-gradient(#F5F7F8, #B0BEC5); border-color: #607D8B; }
.bl-coin.sel { outline: 3px solid var(--select); outline-offset: 2px; }
.bl-coin.empty { visibility: hidden; }
.bl-pool { background: rgba(255,255,255,.75); border: 1px solid rgba(0,0,0,.13); border-radius: 14px; padding: 10px; }
.bl-pool p { margin: 0 0 6px; font-size: 12px; color: #777; }
.bl-pool .coins { display: flex; flex-wrap: wrap; gap: 6px; }
.bl-log { padding: 4px 8px; font-size: 13px; }
.bl-log b { color: var(--navy); }
.bl-log div { margin-top: 4px; }
.bl-tilt { position: absolute; left: 50%; top: 2px; transform: translateX(-50%); font-size: 13px; color: #5D4037; white-space: nowrap; }
.bl-answer .coins { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.bl-answer .row2 { display: flex; gap: 8px; margin-top: 6px; }
.bl-wrap .actions { margin: 0; }
`;

const POOL = 0, LEFT = 1, RIGHT = 2;

export function mount(root, ctx) {
  if (!document.getElementById('bl-css')) document.head.append(el('style', { id: 'bl-css' }, CSS));
  const s = B.byId(ctx.stageId);
  if (!s) { root.append(el('div', { class: 'center-msg' }, '스테이지를 찾을 수 없어요.')); return; }

  let cands = B.initialCandidates(s);
  let place = new Array(s.total).fill(POOL);
  let log = [];
  let tilt = null; // result shown while the pans are untouched
  let showRules = window.innerHeight >= 720;
  let finished = false;

  const rulesBox = el('div', { class: 'bl-rules' }, el('b', {}, s.prompt), ...B.rules(s).map((r) => el('div', {}, `• ${r}`)));
  const scale = el('div', { class: 'bl-scale' });
  const pool = el('div', { class: 'bl-pool' });
  const logBox = el('div', { class: 'bl-log' });
  const main = el('div', { class: 'bl-main' }, scale, el('div', {}, pool, logBox));
  const weighBtn = el('button', { class: 'btn primary', onclick: () => weighNow() }, '⚖️ 달기');
  const clearBtn = el('button', { class: 'btn', onclick: () => clearPans() }, '모두 내리기');
  const restartBtn = el('button', { class: 'btn', onclick: () => restart() }, '처음부터');
  const actions = el('div', { class: 'actions' }, weighBtn, clearBtn, restartBtn,
    el('button', { class: 'btn primary', onclick: () => answer() }, '🔍 정답 맞히기'),
    el('button', { class: 'btn', onclick: () => dialog({ title: '💡 힌트', body: s.hint }) }, '힌트'),
    el('button', { class: 'btn', onclick: () => dialog({ title: '📖 풀이', body: s.solution }) }, '풀이'),
    el('button', { class: 'btn', onclick: () => { showRules = !showRules; draw(); } }, '규칙'));
  root.append(el('div', { class: 'bl-wrap' }, rulesBox, main, actions));

  const on = (side) => place.map((p, i) => (p === side ? i : -1)).filter((i) => i >= 0);
  const remaining = () => s.maxWeighings - log.length;

  function move(i, zone) { if (place[i] !== zone) { place[i] = zone; tilt = null; draw(); } }
  /** Table coin → the pan with fewer coins (left on a tie); coin on a pan → back to the table. */
  function tap(i) {
    if (finished) return;
    const left = on(LEFT), right = on(RIGHT);
    move(i, place[i] !== POOL ? POOL : right.length < left.length ? RIGHT : LEFT);
  }
  function clearPans() { place = new Array(s.total).fill(POOL); tilt = null; draw(); }
  function restart() { cands = B.initialCandidates(s); log = []; finished = false; clearPans(); }

  function weighNow() {
    const left = on(LEFT), right = on(RIGHT);
    if (remaining() <= 0) { toast(`저울은 ${s.maxWeighings}번까지만 쓸 수 있어요. 이제 정답을 맞혀 보세요!`); return; }
    if (!left.length || !right.length) { toast('양쪽 접시에 금화를 올려 주세요'); return; }
    if (left.length !== right.length) { toast(`양쪽에 같은 개수를 올려야 비교할 수 있어요 (${left.length} 대 ${right.length})`); return; }
    const r = B.weigh(cands, left, right, s, remaining() - 1);
    cands = r.cands;
    log.push({ left, right, result: r.result });
    tilt = r.result;
    draw();
  }

  function answer() {
    if (finished) return;
    let pick = null;
    let sign = s.oddType === 'LIGHT' ? -1 : 1;
    let signChosen = !s.needsType;
    const coinsRow = el('div', { class: 'coins' });
    const lightBtn = el('button', { class: 'btn', onclick: () => { sign = -1; signChosen = true; refresh(); } }, '더 가벼워요');
    const heavyBtn = el('button', { class: 'btn', onclick: () => { sign = 1; signChosen = true; refresh(); } }, '더 무거워요');
    const submit = el('button', { class: 'btn primary', onclick: () => { close(); judge(pick, sign); } }, '제출');
    const body = el('div', { class: 'bl-answer' }, el('p', {}, '저울 결과로 확실히 알 수 있는 금화를 고르세요.'), coinsRow,
      s.needsType ? el('div', {}, el('p', {}, '가짜는 진짜보다…'), el('div', { class: 'row2' }, lightBtn, heavyBtn)) : null,
      el('div', { class: 'row' , style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:14px' },
        el('button', { class: 'btn', onclick: () => close() }, '취소'), submit));
    function refresh() {
      coinsRow.replaceChildren(...Array.from({ length: s.coins }, (_, i) => coin(i, 40, () => { pick = i; refresh(); }, pick === i)));
      lightBtn.className = 'btn' + (signChosen && sign < 0 ? ' primary' : '');
      heavyBtn.className = 'btn' + (signChosen && sign > 0 ? ' primary' : '');
      submit.disabled = pick == null || !signChosen;
    }
    refresh();
    const close = dialog({ title: '가짜 금화는?', body, buttons: [] });
  }

  function judge(pick, sign) {
    const v = B.judge(cands, s, pick, sign);
    if (v.success) {
      finished = true;
      ctx.onWin(`${pick + 1}번 금화가 가짜였어요${v.typeText}.\n저울을 ${log.length}번 써서 찾아냈어요.`, { title: '🎉 정답!' });
    } else {
      const why = v.possible ? `아직 확실하지 않았어요. 저울 결과로는 가능한 답이 ${v.options}가지나 남아 있었어요.` : '저울 결과와 맞지 않는 답이에요.';
      dialog({
        title: '🙅 아쉬워요!',
        body: `${why}\n실제 가짜는 ${v.actual.coin + 1}번 금화 (${B.signText(v.actual.sign)})였어요.\n\n📖 ${s.solution}`,
        dismissable: false,
        buttons: [{ text: '목록으로', onclick: () => ctx.onBack() }, { text: '다시 하기', primary: true, onclick: () => restart() }],
      });
    }
  }

  function coin(i, size, onclick, selected = false) {
    const ref = B.isReference(s, i);
    return el('div', {
      class: 'bl-coin' + (ref ? ' ref' : '') + (selected ? ' sel' : ''),
      style: `width:${size}px;height:${size}px;font-size:${Math.round(size * (ref ? 0.3 : 0.42))}px`,
      onclick,
    }, B.coinLabel(s, i));
  }

  function drawScale() {
    const W = scale.clientWidth || 320;
    const H = 250;
    const cx = W / 2, pivotY = 40;
    const arm = W * 0.32;
    const angle = tilt === 1 ? 10 : tilt === -1 ? -10 : 0;
    const rad = (angle * Math.PI) / 180;
    const dx = arm * Math.cos(rad), dy = arm * Math.sin(rad);
    const panW = Math.min(W * 0.34, 300);
    const ends = [[cx - dx, pivotY + dy], [cx + dx, pivotY - dy]];
    const beam = el('div', { class: 'bl-beam', style: `left:${cx - arm}px;width:${arm * 2}px;top:${pivotY - 4}px;transform:rotate(${-angle}deg)` });
    const pans = [LEFT, RIGHT].map((side, k) => {
      const [ex, ey] = ends[k];
      const coins = on(side);
      const rows = coins.length > 8 ? 3 : 2;
      const cols = Math.max(1, Math.ceil(coins.length / rows));
      const size = Math.max(14, Math.min(42, (panW - 12) / cols - 3, 110 / rows - 4));
      return el('div', { class: 'bl-pan', style: `left:${ex - panW / 2}px;top:${ey + 8}px;width:${panW}px` },
        el('div', { class: 'coins' }, ...coins.map((i) => coin(i, size, () => tap(i)))),
        el('div', { class: 'dish' }));
    });
    const text = tilt === 1 ? '왼쪽이 무거워요 ↙' : tilt === -1 ? '오른쪽이 무거워요 ↘' : tilt === 0 ? '수평이에요 ⚖️' : '';
    scale.style.height = `${H}px`;
    scale.replaceChildren(el('div', { class: 'bl-stand' }), el('div', { class: 'bl-foot' }), ...pans, beam, el('div', { class: 'bl-pivot' }),
      el('div', { class: 'bl-tilt' }, text));
  }

  function draw() {
    rulesBox.style.display = showRules ? '' : 'none';
    main.classList.toggle('side', root.clientWidth > 760);
    drawScale();
    const size = s.total > 40 ? 38 : 46;
    pool.replaceChildren(el('p', {}, '탁자 · 금화를 누르면 양쪽 접시에 번갈아 올라가요. 접시 위 금화를 누르면 내려와요.'),
      el('div', { class: 'coins' }, ...Array.from({ length: s.total }, (_, i) => {
        const c = coin(i, size, () => tap(i));
        if (place[i] !== POOL) { c.classList.add('empty'); c.onclick = null; }
        return c;
      })));
    const names = (l) => l.map((i) => B.coinLabel(s, i)).join(', ');
    logBox.replaceChildren(el('b', {}, '저울 기록'),
      ...(log.length ? log.map((w, n) => el('div', {}, `${n + 1}번째: [${names(w.left)}] 대 [${names(w.right)}] → ${w.result === 1 ? '왼쪽이 무거워요 ↙' : w.result === -1 ? '오른쪽이 무거워요 ↘' : '수평이에요 ⚖️'}`))
        : [el('div', { style: 'color:#888;font-size:12px' }, '아직 저울을 쓰지 않았어요.')]));
    const left = on(LEFT), right = on(RIGHT);
    weighBtn.disabled = remaining() <= 0 || !left.length || !right.length || finished;
    clearBtn.disabled = !left.length && !right.length;
    restartBtn.disabled = !log.length;
    ctx.setSubtitle(`저울 ${log.length}/${s.maxWeighings}번 사용`);
  }

  const ro = new ResizeObserver(() => drawScale());
  ro.observe(scale);
  draw();
  return () => ro.disconnect();
}
