// 미니 퍼즐 웹앱 — shell: home, level choice, "이어서 하기", Begent login, clear records and their sync.
// Each game is an ES module in /games/<key>.js; see games/README.md for the contract.
import { el, toast, dialog } from './ui.js';
import * as records from './records.js';
import * as account from './account.js';

const LEVELS = [
  { key: 'easy', label: '초급', color: 'var(--mint)' },
  { key: 'medium', label: '중급', color: 'var(--gold)' },
  { key: 'hard', label: '고급', color: 'var(--coral)' },
];

export const GAMES = [
  { key: 'klondike', section: 'cards', title: '클론다이크', icon: '🃏', summary: '7줄 솔리테어의 기본', color: '#2E7D32',
    rules: '같은 무늬의 A부터 K까지 위쪽 4칸에 쌓으세요. 아래 7줄에서는 색을 번갈아 가며 숫자를 하나씩 낮춰 쌓고, 빈 줄에는 K만 놓을 수 있어요.',
    levels: ['한 장씩 넘기기 · 자동 풀이로 검증된 쉬운 배치', '한 장씩 넘기기 · 무작위 배치', '세 장씩 넘기기 · 무작위 배치'] },
  { key: 'spider', section: 'cards', title: '스파이더', icon: '🕷', summary: '같은 무늬로 K→A 완성', color: '#37474F',
    rules: 'K부터 A까지 같은 무늬로 이어지면 자동으로 치워져요. 8묶음을 모두 치우면 승리! 카드는 숫자가 하나 큰 카드 위에 무늬 상관없이 놓을 수 있지만, 묶음으로 옮기려면 같은 무늬여야 해요.',
    levels: ['1가지 무늬 (♠)', '2가지 무늬 (♠♥)', '4가지 무늬 (♠♥♦♣)'] },
  { key: 'freecell', section: 'cards', title: '프리셀', icon: '🗃', summary: '빈 칸을 활용하는 전략 카드', color: '#1565C0',
    rules: '모든 카드가 처음부터 공개돼요. 왼쪽 위 빈 칸(프리셀)에 카드를 잠시 보관하며, 색을 번갈아 숫자를 낮춰 쌓고 A부터 K까지 정리하세요.',
    levels: ['프리셀 4칸 · 풀이 가능 검증', '프리셀 3칸 · 풀이 가능 검증', '프리셀 2칸 · 풀이 가능 검증'] },
  { key: 'pyramid', section: 'cards', title: '피라미드', icon: '🔺', summary: '두 장의 합을 13으로', color: '#AD6800',
    rules: '합이 13이 되는 두 장을 골라 치우세요 (A=1, J=11, Q=12, K=13). K는 혼자 치울 수 있어요. 아래 두 장에 가려지지 않은 카드만 고를 수 있어요.',
    levels: ['덱 무제한 재사용 · 풀이 가능 검증', '덱 3회까지 · 풀이 가능 검증', '덱 2회까지 · 풀이 가능 검증'] },
  { key: 'tripeaks', section: 'cards', title: '트라이픽스', icon: '🏔️', summary: '±1 카드로 세 봉우리 정복', color: '#6A1B9A',
    rules: '버림 더미 맨 위 카드보다 1 크거나 작은 카드를 눌러 옮기세요. 연속으로 옮길수록 콤보! 막히면 덱에서 새 카드를 넘기세요.',
    levels: ['K↔A 연결 허용 · 풀이 가능 검증', 'K↔A 연결 없음 · 풀이 가능 검증', 'K↔A 연결 없음 · 수읽기가 필요한 배치'] },
  { key: 'sudoku', section: 'puzzle', title: '스도쿠', icon: '🔢', summary: '9×9 숫자 퍼즐', color: '#C62828',
    rules: '각 가로줄, 세로줄, 3×3 칸에 1~9가 한 번씩만 들어가도록 채우세요.',
    levels: ['힌트 36개 이상 · 기본 기법만으로 풀림', '힌트 30개 안팎 · 기본 기법만으로 풀림', '힌트 27개 이하 · 고급 기법 필요'] },
  { key: 'sokoban', section: 'puzzle', title: '창고 정리', icon: '📦', summary: '상자를 밀어 목표 지점으로', color: '#8D6E63',
    rules: '방향키, 화면 밀기 또는 방향 버튼으로 일꾼을 움직여 모든 상자를 목표(●) 위로 옮기세요. 상자는 밀 수만 있고 당길 수 없어요.',
    levels: ['상자 2개 · 작은 방', '상자 3개 · 중간 방', '상자 4개 · 넓은 방'] },
  { key: 'river', section: 'puzzle', kind: 'stages', title: '강 건너기', icon: '⛵', summary: '선교사·식인종 등 논리 퍼즐', color: '#00838F',
    rules: '조건을 지키며 모두 강을 건너게 하세요. 인물을 눌러 배에 태우고 \'출발\'을 누르세요. 불가능한 함정 문제도 섞여 있어요.' },
  { key: 'balance', section: 'puzzle', kind: 'stages', title: '천칭 저울', icon: '⚖️', summary: '저울로 가짜 금화를 찾아라', color: '#5E35B1',
    rules: '정해진 횟수만 저울을 써서 무게가 다른 가짜 금화를 찾아내세요.' },
  { key: 'parking', section: 'local', title: '주차장 탈출', icon: '🚗', summary: '차를 앞뒤로 빼서 주차장 비우기', color: '#455A64',
    rules: '차를 앞이나 뒤로 밀면 막힐 때까지 달려요. 가는 길이 주차장 끝까지 비어 있으면 밖으로 빠져나가요. 차를 톡 누르면 앞쪽으로 출발해요. 모든 차를 빼내면 성공!',
    levels: ['6×6 주차장 · 차 9대 안팎', '7×7 주차장 · 차 14대 안팎 · 트럭 등장', '8×8 주차장 · 차 20대 안팎 · 트럭 많음'] },
  { key: 'tangram', section: 'local', title: '칠교 맞추기', icon: '🔷', summary: '일곱 조각으로 모양 채우기', color: '#00897B',
    rules: '일곱 조각(큰 삼각형 2, 중간 삼각형 1, 작은 삼각형 2, 정사각형 1, 평행사변형 1)을 모두 써서 가운데 그림자를 빈틈없이 채우세요. 조각을 끌어서 옮기고, 조각을 누르면 45°씩 돌아가요. 평행사변형은 \'뒤집기\' 버튼으로 뒤집을 수 있어요. 꼭짓점 가까이에 놓으면 자석처럼 딱 붙어요.',
    levels: ['기본 도형 · 조각 위치 안내선 표시', '도형과 간단한 그림 · 안내선 없음', '동물·사물 그림 · 안내선 없음'] },
  { key: 'arrow', section: 'local', title: '화살표 탈출', icon: '➡️', summary: '화살표 방향으로 밀어 내보내기', color: '#F4511E',
    rules: '화살표 줄을 머리가 가리키는 방향으로 밀면, 앞이 비어 있을 때 꼬리까지 따라 미끄러져 빠져나가요. 앞이 막혀 있으면 부딪혀 되돌아오고 실수가 하나 늘어요. 줄을 톡 누르면 그 줄과 나갈 길이 표시돼요. 모든 화살표를 내보내면 성공!',
    levels: ['6×6 판 · 짧은 화살표 · 실수 제한 없음', '8×8 판 · 구불구불한 화살표 · 실수 5번까지', '10×10 판 · 긴 화살표가 빽빽 · 실수 3번까지'] },
  { key: 'oneline', section: 'local', title: '한붓그리기', icon: '✍️', summary: '모든 칸을 한 번에 이어 그리기', color: '#7CB342',
    rules: '시작 칸(동그라미)에서 손가락을 떼지 않고 옆 칸으로 이어 그려, 모든 칸을 한 번씩만 지나가세요. 지나온 칸으로 되돌아가면 길이 그만큼 지워지고, 손을 뗀 뒤에는 길의 끝이나 길 위의 칸에서 다시 이어 그릴 수 있어요.',
    levels: ['5×5 판 · 20칸 이상', '7×7 판 · 40칸 이상', '9×9 판 · 65칸 이상'] },
  { key: 'blocks', section: 'local', title: '블록 줄 지우기', icon: '🟨', summary: '블록을 놓아 가로·세로 줄 터뜨리기', color: '#5C6BC0',
    rules: '아래에 나오는 블록 3개를 끌어다 8×8 판에 놓으세요. 가로나 세로 한 줄이 꽉 차면 터지면서 점수를 얻어요. 여러 줄을 한 번에 지우거나 연달아 지우면(콤보) 보너스! 블록은 돌릴 수 없고, 3개를 다 쓰면 새 블록이 나와요. 놓을 곳이 없으면 게임 끝 · 목표 점수를 넘기면 클리어예요.',
    levels: ['목표 1,500점 · 작은 블록 위주 · 놓을 곳 있는 블록 보장 · 되돌리기', '목표 3,000점 · 보통 블록 구성', '목표 5,000점 · 큰 블록이 자주 나옴 · 시작부터 돌 6칸'] },
  { key: 'poly', section: 'local', title: '조각 채우기', icon: '🧩', summary: '블록 조각을 돌려 판 채우기', color: '#D81B60',
    rules: '아래 조각들을 끌어다 판 위에 놓으세요. 조각을 누르면 돌아가고, \'뒤집기\'로 뒤집을 수 있어요. 빈틈도 겹침도 없이 판을 꼭 맞게 채우면 성공! 사각형 판은 네모 칸 조각으로, 삼각형 판은 세모 칸 조각으로 채워요.',
    levels: ['4×5 사각형 판 · 조각 4~5개', '5×6 사각형 판 또는 한 변 5 삼각형 판 · 조각 6~7개', '6×7·7×7 사각형 판 또는 한 변 7 삼각형 판 · 조각 9~11개'] },
];
const gameByKey = Object.fromEntries(GAMES.map((g) => [g.key, g]));

const app = document.getElementById('app');
let cleanup = null; // unmount function of the running game

// ---------------------------------------------------------------- saves ("이어서 하기")
const SAVE_PREFIX = 'mp_save_';
function loadSave(game) {
  try { return JSON.parse(localStorage.getItem(SAVE_PREFIX + game)); } catch { return null; }
}
function writeSave(game, level, puzzle, state) {
  try {
    localStorage.setItem(SAVE_PREFIX + game, JSON.stringify({ level, puzzle, state: state ?? null, savedAt: Date.now() }));
  } catch { /* storage full: continuing just won't be offered */ }
}
function clearSave(game) { localStorage.removeItem(SAVE_PREFIX + game); }

function agoText(at) {
  const min = Math.floor((Date.now() - at) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전`;
  return `${Math.floor(min / 1440)}일 전`;
}

// ---------------------------------------------------------------- layout helpers
function topbar({ title, sub, onBack, right = [] }) {
  return el('header', { class: 'topbar' + (onBack ? '' : ' home-head') },
    onBack ? el('button', { class: 'icon', title: '뒤로', onclick: onBack }, '←') : null,
    el('div', { class: 'title' }, el('h1', {}, title), sub ? el('div', { class: 'sub' }, sub) : null),
    ...right);
}

function render(...nodes) {
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  app.replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

function go(hash) { location.hash = hash; }

// ---------------------------------------------------------------- account button / dialog
function accountButton() {
  const u = account.user();
  return el('button', { class: 'text', onclick: openAccount, title: 'Begent 계정' }, u ? `👤 ${u.name || u.username}` : '로그인');
}

function openAccount() {
  const u = account.user();
  if (!u) {
    dialog({
      title: 'Begent 계정',
      body: '로그인하면 클리어 기록이 서버에 저장되고 앱·다른 기기와 동기화돼요.\n로그인 전에 깬 기록도 함께 올라가요.',
      buttons: [
        { text: '닫기' },
        { text: 'Begent 계정으로 로그인', primary: true, onclick: () => account.login(location.hash || '#/') },
      ],
    });
    return;
  }
  const st = records.syncStatus();
  dialog({
    title: `${u.name || u.username} 님`,
    body: st.at ? `마지막 동기화: ${agoText(st.at)}${st.error ? `\n(실패: ${st.error})` : ''}` : '아직 동기화하지 않았어요.',
    column: true,
    buttons: [
      { text: '지금 동기화', primary: true, onclick: async () => {
        const ok = await records.sync();
        toast(ok ? '동기화했어요' : `동기화 실패: ${records.syncStatus().error}`);
        route();
      } },
      { text: 'Begent 계정 관리', onclick: () => window.open(account.ACCOUNT_URL, '_blank', 'noopener') },
      { text: '로그아웃', onclick: () => account.logout() },
      { text: '닫기' },
    ],
  });
}

// ---------------------------------------------------------------- screens
function homeScreen() {
  const tile = (g) => el('button', { class: 'tile', style: `background:${g.color}`, onclick: () => go(`#/game/${g.key}`) },
    el('div', { class: 'ic' }, g.icon),
    el('div', {}, el('b', {}, g.title), el('small', {}, g.summary)));
  render(
    topbar({ title: '미니 퍼즐', sub: '카드 · 숫자 · 논리 퍼즐 모음', right: [accountButton()] }),
    el('main', { class: 'page' },
      el('div', { class: 'section-title' }, '솔리테어 카드 게임'),
      el('div', { class: 'grid' }, ...GAMES.filter((g) => g.section === 'cards').map(tile)),
      el('div', { class: 'section-title' }, '퍼즐'),
      el('div', { class: 'grid' }, ...GAMES.filter((g) => g.section === 'puzzle').map(tile)),
      el('div', { class: 'section-title' }, '탈출 · 조각 퍼즐'),
      el('div', { class: 'grid' }, ...GAMES.filter((g) => g.section === 'local').map(tile)),
      el('p', { class: 'note' },
        account.user() ? '로그인한 동안 클리어 기록이 안드로이드 앱과 동기화돼요. ' : '로그인하면 클리어 기록이 안드로이드 앱과 동기화돼요. ',
        el('a', { href: 'https://store.begentgroup.com/#/app/app-40a580', target: '_blank', rel: 'noopener' }, '앱 받기'))),
  );
}

function levelScreen(g) {
  const saved = loadSave(g.key);
  const savedLevel = saved && LEVELS.find((l) => l.key === saved.level);
  render(
    topbar({ title: g.title, sub: '난이도 선택 · 서버에서 새 문제를 받아와요', onBack: () => go('#/'), right: [accountButton()] }),
    el('main', { class: 'page level-page' },
      el('div', { class: 'big-icon' }, g.icon),
      el('p', { class: 'rules' }, g.rules),
      ...LEVELS.map((l, i) => el('button', { class: 'level-card', onclick: () => go(`#/play/${g.key}/${l.key}`) },
        el('div', { class: 'badge', style: `background:${l.color}` }, l.label),
        el('div', { class: 'info' }, g.levels[i], el('small', {}, `클리어 ${records.wins(`${g.key}_${l.key}`)}회`)))),
      savedLevel ? el('button', { class: 'level-card', onclick: () => go(`#/play/${g.key}/resume`) },
        el('div', { class: 'badge', style: 'background:var(--navy);font-size:22px' }, '▶'),
        el('div', { class: 'info' }, el('b', {}, '이어서 하기'), el('small', {}, `${savedLevel.label} · ${agoText(saved.savedAt)} 저장`))) : null,
    ),
  );
}

// ---------------------------------------------------------------- stage-list games (강 건너기, 천칭 저울)
const stageCache = {};
async function fetchStages(game) {
  if (!stageCache[game]) {
    const r = await fetch(`/api/stages/${game}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    stageCache[game] = j;
  }
  return stageCache[game];
}
const allStages = (list) => list.groups.flatMap((gr) => gr.stages);

async function stageListScreen(g) {
  const main = el('main', { class: 'page level-page' }, el('div', { class: 'center-msg' }, el('div', { class: 'spinner' })));
  render(topbar({ title: g.title, sub: '문제를 골라 풀어 보세요', onBack: () => go('#/'), right: [accountButton()] }), main);
  let list;
  try { list = await fetchStages(g.key); } catch (e) {
    main.replaceChildren(el('div', { class: 'center-msg' }, `목록을 받아오지 못했어요.\n${e.message}`,
      el('button', { class: 'btn primary', onclick: () => stageListScreen(g) }, '다시 시도')));
    return;
  }
  const colors = ['var(--mint)', 'var(--gold)', 'var(--coral)', 'var(--navy)'];
  main.replaceChildren(
    el('div', { class: 'big-icon' }, g.icon),
    el('p', { class: 'rules' }, list.rules || g.rules),
    ...list.groups.map((gr, gi) => [
      el('div', { class: 'section-title', style: 'margin-top:18px' }, gr.title),
      ...gr.stages.map((st) => {
        const cleared = records.wins(`${g.key}_${st.id}`) > 0;
        const best = records.wins(`${g.key}_${st.id}_best`) > 0;
        return el('button', { class: 'level-card', onclick: () => go(`#/stage/${g.key}/${st.id}`) },
          el('div', { class: 'badge', style: `background:${cleared ? colors[gi % colors.length] : '#bbb'};font-size:20px` }, best ? '★' : cleared ? '✓' : '?'),
          el('div', { class: 'info' }, el('b', {}, st.title), st.info ? el('small', {}, st.info) : null));
      }),
    ]).flat(),
  );
}

async function stagePlayScreen(g, stageId) {
  const sub = el('div', { class: 'sub' }, '');
  const root = el('div', { class: 'game-root' });
  render(el('header', { class: 'topbar' },
    el('button', { class: 'icon', title: '목록', onclick: () => go(`#/game/${g.key}`) }, '←'),
    el('div', { class: 'title' }, el('h1', {}, g.title), sub)), el('div', { class: 'game' }, root));
  let list, mod;
  try {
    [list, mod] = await Promise.all([fetchStages(g.key), import(`./games/${g.key}.js`)]);
  } catch (e) {
    root.replaceChildren(el('div', { class: 'center-msg' }, `불러오지 못했어요.\n${e.message}`));
    return;
  }
  const stages = allStages(list);
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx < 0) return go(`#/game/${g.key}`);
  const stage = stages[idx];
  sub.textContent = stage.title;
  let won = false;
  cleanup = mod.mount(root, {
    stageId,
    stage,
    onWin: (message, opts = {}) => {
      if (won) return;
      won = true;
      records.addWin(`${g.key}_${stageId}`);
      if (opts.best) records.addWin(`${g.key}_${stageId}_best`);
      const next = stages[idx + 1];
      dialog({
        title: opts.title || '🎉 성공!',
        body: message || '문제를 풀었어요.',
        buttons: [
          { text: '목록', onclick: () => go(`#/game/${g.key}`) },
          next ? { text: '다음 문제', primary: true, onclick: () => go(`#/stage/${g.key}/${next.id}`) } : { text: '확인', primary: true },
        ],
      });
    },
    onBack: () => go(`#/game/${g.key}`),
    openStage: (id) => go(`#/stage/${g.key}/${id}`),
    setSubtitle: (text) => { sub.textContent = text ? `${stage.title} · ${text}` : stage.title; },
  }) || null;
}

async function fetchPuzzle(game, level) {
  const r = await fetch(`/api/puzzle/${game}?level=${level}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

async function playScreen(g, levelKey) {
  const resume = levelKey === 'resume' ? loadSave(g.key) : null;
  if (levelKey === 'resume' && !resume) return go(`#/game/${g.key}`);
  const level = LEVELS.find((l) => l.key === (resume ? resume.level : levelKey));
  if (!level) return go(`#/game/${g.key}`);
  const token = Symbol('play'); // ignore stale async results after navigating away
  playScreen.current = token;

  const sub = el('div', { class: 'sub' }, level.label);
  const root = el('div', { class: 'game-root' });
  let newGame = () => {};
  const header = el('header', { class: 'topbar' },
    el('button', { class: 'icon', title: '뒤로', onclick: () => go(`#/game/${g.key}`) }, '←'),
    el('div', { class: 'title' }, el('h1', {}, g.title), sub),
    el('button', { class: 'text', onclick: () => newGame() }, '새 문제'));
  render(header, el('div', { class: 'game' }, root));

  let mod;
  try {
    mod = await import(`./games/${g.key}.js`);
  } catch (e) {
    console.error(e);
    root.replaceChildren(el('div', { class: 'center-msg' }, '게임을 불러오지 못했어요.', el('small', {}, String(e.message || e))));
    return;
  }

  const start = async (fromSave) => {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    sub.textContent = level.label;
    let puzzle, state = null;
    if (fromSave) {
      puzzle = fromSave.puzzle;
      state = fromSave.state;
    } else {
      root.replaceChildren(el('div', { class: 'center-msg' }, el('div', { class: 'spinner' }), `서버에서 ${level.label} 문제를 받아오는 중…`));
      try {
        puzzle = await fetchPuzzle(g.key, level.key);
      } catch (e) {
        if (playScreen.current !== token) return;
        root.replaceChildren(el('div', { class: 'center-msg' }, `문제를 받아오지 못했어요.\n${e.message}`,
          el('button', { class: 'btn primary', onclick: () => start(null) }, '다시 시도')));
        return;
      }
      if (playScreen.current !== token) return;
      writeSave(g.key, level.key, puzzle, null); // a new puzzle replaces the earlier unfinished one
    }
    root.replaceChildren();
    let won = false;
    cleanup = mod.mount(root, {
      puzzle,
      level: level.key,
      saved: state,
      onSave: (s) => { if (!won) writeSave(g.key, level.key, puzzle, s); },
      onWin: (message, opts = {}) => {
        if (won) return;
        won = true;
        clearSave(g.key);
        records.addWin(`${g.key}_${level.key}`);
        dialog({
          title: opts.title || '🎉 완성!',
          body: message || '퍼즐을 풀었어요.',
          buttons: [
            { text: '나가기', onclick: () => go(`#/game/${g.key}`) },
            // games that go on after the target (블록 줄 지우기) can keep playing; nothing more is saved
            ...(opts.keepPlaying ? [{ text: '계속하기' }] : []),
            { text: '새 문제', primary: true, onclick: () => start(null) },
          ],
        });
      },
      onNewGame: () => start(null),
      onBack: () => go(`#/game/${g.key}`),
      setSubtitle: (text) => { sub.textContent = text ? `${level.label} · ${text}` : level.label; },
    }) || null;
  };
  newGame = () => start(null);
  start(resume);
}

// ---------------------------------------------------------------- router
function route() {
  const parts = (location.hash || '#/').slice(2).split('/').filter(Boolean);
  if (parts[0] === 'game' && gameByKey[parts[1]]) {
    const g = gameByKey[parts[1]];
    return g.kind === 'stages' ? stageListScreen(g) : levelScreen(g);
  }
  if (parts[0] === 'stage' && gameByKey[parts[1]]?.kind === 'stages') return stagePlayScreen(gameByKey[parts[1]], parts.slice(2).join('/'));
  if (parts[0] === 'play' && gameByKey[parts[1]]) return playScreen(gameByKey[parts[1]], parts[2]);
  if (parts.length) return go('#/');
  homeScreen();
}

window.addEventListener('hashchange', route);
records.onChange(() => {
  // refresh the counts shown on the level screen after a background sync
  if ((location.hash || '').startsWith('#/game/')) route();
});

(async () => {
  await account.init();
  route();
  const err = new URLSearchParams(location.search).get('login_error');
  if (err) {
    toast(`로그인 실패: ${err}`);
    history.replaceState(null, '', '/' + location.hash);
  }
  if (account.user()) records.sync();
})();
