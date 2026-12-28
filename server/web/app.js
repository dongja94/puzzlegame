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
      el('p', { class: 'note' },
        '강 건너기, 천칭 저울, 주차장 탈출 등 더 많은 퍼즐은 안드로이드 앱에서 할 수 있어요. ',
        el('a', { href: 'https://store.begentgroup.com/#/app/app-40a580', target: '_blank', rel: 'noopener' }, '앱 받기'),
        el('br'),
        account.user() ? '로그인한 동안 클리어 기록이 앱과 동기화돼요.' : '로그인하면 클리어 기록이 앱과 동기화돼요.')),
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
      onWin: (message) => {
        if (won) return;
        won = true;
        clearSave(g.key);
        records.addWin(`${g.key}_${level.key}`);
        dialog({
          title: '🎉 완성!',
          body: message || '퍼즐을 풀었어요.',
          buttons: [
            { text: '나가기', onclick: () => go(`#/game/${g.key}`) },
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
  if (parts[0] === 'game' && gameByKey[parts[1]]) return levelScreen(gameByKey[parts[1]]);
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
