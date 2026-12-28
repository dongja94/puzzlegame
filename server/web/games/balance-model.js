// 천칭 저울 — stages, adversarial scale and exact solver (pure; port of the Android BalanceModel.kt).
// A candidate ("fake") is { coin, sign }: the odd coin and whether it is heavier (+1) or lighter (-1).

const DIFF_ORDER = ['입문', '쉬움', '보통', '어려움', '최고난도', '보스', '최종 보스'];

function parseStage(o) {
  const oddType = o.oddType === 'heavy' ? 'HEAVY' : o.oddType === 'light' ? 'LIGHT' : 'UNKNOWN';
  const s = {
    stage: o.stage,
    id: `stage${o.stage}`,
    difficulty: o.difficulty,
    coins: o.coins,
    oddType,
    findAndType: o.goal === 'findAndType',
    referenceCoins: o.referenceCoins || 0,
    maxWeighings: o.maxWeighings,
    prompt: o.prompt,
    hint: o.hint || '',
    solution: o.solution || '',
  };
  s.total = s.coins + s.referenceCoins;
  /** The answer must include heavier/lighter (only when the player was not told the type). */
  s.needsType = oddType === 'UNKNOWN' && s.findAndType;
  /** For the solver: only the coin has to be identified, not its type. */
  s.findOnly = oddType === 'UNKNOWN' && !s.findAndType;
  return s;
}

export function stages() { return BALANCE_DATA.stages.map(parseStage).sort((a, b) => a.stage - b.stage); }
export function title() { return BALANCE_DATA.title; }
export function byId(id) { return stages().find((s) => s.id === id) || null; }
export const difficulties = () => [...new Set(stages().map((s) => s.difficulty))].sort((a, b) => DIFF_ORDER.indexOf(a) - DIFF_ORDER.indexOf(b));

export const isReference = (s, i) => i >= s.coins;
export const coinLabel = (s, i) => (isReference(s, i) ? '기준' : `${i + 1}`);
export const signText = (sign) => (sign > 0 ? '무거움' : '가벼움');

export function initialCandidates(s) {
  const out = [];
  for (let i = 0; i < s.coins; i++) {
    if (s.oddType !== 'LIGHT') out.push({ coin: i, sign: 1 });
    if (s.oddType !== 'HEAVY') out.push({ coin: i, sign: -1 });
  }
  return out;
}

export function rules(s) {
  const r = [];
  r.push(s.oddType === 'HEAVY' ? '가짜 금화 1개는 진짜보다 무거워요.'
    : s.oddType === 'LIGHT' ? '가짜 금화 1개는 진짜보다 가벼워요.'
      : '가짜 금화 1개가 있지만, 무거운지 가벼운지는 몰라요.');
  r.push(s.needsType ? '어느 금화가 가짜인지와 함께, 무거운지 가벼운지도 맞혀야 해요.' : '어느 금화가 가짜인지만 맞히면 돼요.');
  if (s.referenceCoins > 0) r.push(`'기준' 금화 ${s.referenceCoins}개는 진짜인 게 확실해요.`);
  r.push(`저울은 ${s.maxWeighings}번까지 쓸 수 있어요. 양쪽 접시에 같은 개수를 올려야 비교할 수 있어요.`);
  r.push('찍으면 안 돼요! 저울 결과만으로 확실히 알 수 있을 때 맞혀야 정답이에요.');
  return r;
}

/** Which way the scale tips if f is the odd coin: 1 = left heavier, -1 = right heavier, 0 = balanced. */
export function outcome(f, left, right) {
  if (left.includes(f.coin)) return f.sign;
  if (right.includes(f.coin)) return -f.sign;
  return 0;
}

/** The player's knowledge as solver counts (unknown, maybe-heavy, maybe-light, known genuine). */
export function state(cands, s) {
  const heavy = new Set(cands.filter((c) => c.sign > 0).map((c) => c.coin));
  const light = new Set(cands.filter((c) => c.sign < 0).map((c) => c.coin));
  let u = 0, h = 0, l = 0;
  for (let i = 0; i < s.coins; i++) {
    const ph = heavy.has(i), pl = light.has(i);
    if (ph && pl) u++; else if (ph) h++; else if (pl) l++;
  }
  return { u, h, l, g: s.total - u - h - l };
}

/**
 * Weighs left against right. The odd coin is not fixed in advance: the scale answers so the player is
 * left with the hardest position that still agrees with every earlier result, so only real deduction
 * wins. Returns { result, cands }.
 */
export function weigh(cands, left, right, s, weighingsLeft, random = Math.random) {
  const groups = new Map();
  for (const c of cands) {
    const o = outcome(c, left, right);
    if (!groups.has(o)) groups.set(o, []);
    groups.get(o).push(c);
  }
  const entries = [...groups.entries()];
  for (let i = entries.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [entries[i], entries[j]] = [entries[j], entries[i]]; }
  const score = (list) => ({
    solvable: solvable(state(list, s), weighingsLeft, s.findOnly) ? 1 : 0,
    coins: new Set(list.map((c) => c.coin)).size,
    size: list.length,
  });
  const scored = entries.map(([k, v]) => ({ k, v, sc: score(v) }));
  // stable sort: unsolvable first, then most distinct coins, then most candidates
  scored.sort((a, b) => a.sc.solvable - b.sc.solvable || b.sc.coins - a.sc.coins || b.sc.size - a.sc.size);
  return { result: scored[0].k, cands: scored[0].v };
}

/** Is the answer certain for this pick? */
export function judge(cands, s, pick, sign) {
  const coins = new Set(cands.map((c) => c.coin));
  const certain = s.needsType
    ? cands.length === 1 && cands[0].coin === pick && cands[0].sign === sign
    : coins.size === 1 && coins.has(pick);
  if (certain) {
    const types = new Set(cands.map((c) => c.sign));
    return { success: true, typeText: types.size === 1 ? ` (${signText([...types][0])})` : '' };
  }
  const possible = s.needsType ? cands.some((c) => c.coin === pick && c.sign === sign) : coins.has(pick);
  const actual = cands.find((c) => (s.needsType ? !(c.coin === pick && c.sign === sign) : c.coin !== pick)) || cands[0];
  const options = s.needsType ? cands.length : coins.size;
  return { success: false, possible, actual, options };
}

// ---------------------------------------------------------------------------
// Exact solver on the counting abstraction: coins are only distinguished by what is known about them.
// ---------------------------------------------------------------------------
const memo = new Map();

export function done(st, findOnly) { return findOnly ? st.u + st.h + st.l <= 1 : 2 * st.u + st.h + st.l <= 1; }

export function solvable(st, k, findOnly) {
  if (done(st, findOnly)) return true;
  if (k <= 0) return false;
  const cands = 2 * st.u + st.h + st.l;
  const pow = 3 ** k;
  if (cands > (findOnly ? 2 * pow : pow)) return false;
  const g = Math.min(st.g, st.u + st.h + st.l); // extra genuine coins never help
  const s2 = { u: st.u, h: st.h, l: st.l, g };
  const key = `${st.u},${st.h},${st.l},${g},${k},${findOnly ? 1 : 0}`;
  if (memo.has(key)) return memo.get(key);
  let r = false;
  outer: for (const m of movesOf(s2)) {
    for (const o of outcomes(s2, m)) if (!solvable(o, k - 1, findOnly)) continue outer;
    r = true;
    break;
  }
  memo.set(key, r);
  return r;
}

function* movesOf(s) {
  for (let lu = 0; lu <= s.u; lu++) for (let ru = 0; ru <= s.u - lu; ru++)
    for (let lh = 0; lh <= s.h; lh++) for (let rh = 0; rh <= s.h - lh; rh++)
      for (let ll = 0; ll <= s.l; ll++) for (let rl = 0; rl <= s.l - ll; rl++) {
        const a = lu + lh + ll, b = ru + rh + rl;
        if (a + b === 0) continue;
        const diff = a - b;
        if (Math.abs(diff) > s.g) continue;
        yield { lu, lh, ll, lg: diff < 0 ? -diff : 0, ru, rh, rl, rg: diff > 0 ? diff : 0 };
      }
}

function outcomes(s, m) {
  const onScale = m.lu + m.lh + m.ll + m.ru + m.rh + m.rl;
  const off = { u: s.u - m.lu - m.ru, h: s.h - m.lh - m.rh, l: s.l - m.ll - m.rl, g: s.g + onScale };
  const leftDown = { u: 0, h: m.lu + m.lh, l: m.ru + m.rl, g: s.g + (s.u + s.h + s.l - m.lu - m.lh - m.ru - m.rl) };
  const rightDown = { u: 0, h: m.ru + m.rh, l: m.lu + m.ll, g: s.g + (s.u + s.h + s.l - m.ru - m.rh - m.lu - m.ll) };
  return [off, leftDown, rightDown].filter((x) => 2 * x.u + x.h + x.l > 0);
}

// Stage data copied from app/src/main/assets/balance_stages.json (keep in sync).
export const BALANCE_DATA = {
 "title": "천칭저울 탐정 - 다른 추를 찾아라",
 "stages": [
  {
   "stage": 1,
   "difficulty": "입문",
   "coins": 3,
   "oddType": "heavy",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 1,
   "prompt": "금화 3개 중 1개가 가짜예요. 가짜는 진짜보다 무거워요. 저울을 딱 1번만 써서 가짜를 찾아보세요.",
   "hint": "저울에 2개만 올려도 3개 모두에 대해 알 수 있어요.",
   "solution": "1개 대 1개를 잰다. 기울면 내려간 쪽이 가짜, 수평이면 저울에 올리지 않은 1개가 가짜."
  },
  {
   "stage": 2,
   "difficulty": "입문",
   "coins": 4,
   "oddType": "light",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "금화 4개 중 1개가 가짜예요. 가짜는 더 가벼워요. 저울 2번 안에 찾아보세요.",
   "hint": "이번에는 올라가는 쪽이 수상해요.",
   "solution": "1개 대 1개를 잰다. 기울면 올라간 쪽이 가짜. 수평이면 남은 2개끼리 재서 올라간 쪽이 가짜."
  },
  {
   "stage": 3,
   "difficulty": "쉬움",
   "coins": 8,
   "oddType": "heavy",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "금화 8개 중 무거운 가짜가 1개 있어요. 저울 2번 안에 찾아보세요.",
   "hint": "반으로 나누면 횟수가 모자라요. 세 묶음으로 나눠 보세요.",
   "solution": "3개 대 3개(2개는 남겨 둠). 기울면 무거운 쪽 3개 중 1개 대 1개, 수평이면 남은 2개끼리 잰다."
  },
  {
   "stage": 4,
   "difficulty": "쉬움",
   "coins": 9,
   "oddType": "heavy",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "금화가 9개로 늘었어요! 무거운 가짜 1개를 여전히 2번 안에 찾을 수 있을까요?",
   "hint": "9 = 3 × 3",
   "solution": "3개 대 3개(3개는 남겨 둠)로 가짜가 든 3개 묶음을 찾고, 그 3개 중 1개 대 1개를 잰다."
  },
  {
   "stage": 5,
   "difficulty": "쉬움",
   "coins": 7,
   "oddType": "light",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "금화 7개 중 가벼운 가짜가 1개 있어요. 저울 2번이면 충분해요.",
   "hint": "묶음 크기가 꼭 똑같을 필요는 없어요. 저울 양쪽만 같으면 돼요.",
   "solution": "3개 대 3개(1개는 남겨 둠). 기울면 올라간 3개 중 1개 대 1개, 수평이면 남은 1개가 가짜."
  },
  {
   "stage": 6,
   "difficulty": "보통",
   "coins": 20,
   "oddType": "heavy",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 3,
   "prompt": "보물상자에서 금화 20개가 나왔어요. 무거운 가짜 1개를 저울 3번 안에 찾아보세요.",
   "hint": "첫 측정 뒤 남은 후보가 9개 이하가 되도록 나눠야 해요.",
   "solution": "7개 대 7개(6개는 남겨 둠). 기울면 무거운 쪽 7개를 3 대 3(1개 남김), 수평이면 남은 6개를 2 대 2(2개 남김)로 나누고, 마지막에 1개 대 1개."
  },
  {
   "stage": 7,
   "difficulty": "보통",
   "coins": 27,
   "oddType": "light",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 3,
   "prompt": "금화 27개 중 가벼운 가짜 1개! 저울 3번으로 찾아내세요.",
   "hint": "27 = 3 × 3 × 3",
   "solution": "9개 대 9개 → 3개 대 3개 → 1개 대 1개. 매번 올라간 쪽(수평이면 남겨 둔 묶음)으로 후보를 좁힌다."
  },
  {
   "stage": 8,
   "difficulty": "보통",
   "coins": 3,
   "oddType": "unknown",
   "goal": "findAndType",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "이번 가짜 금화는 무거운지 가벼운지 몰라요! 3개 중 가짜를 찾고, 무거운지 가벼운지도 맞혀 보세요. 저울은 2번.",
   "hint": "첫 측정에서 수평이 나오면, 저울에 올렸던 두 개는 진짜 기준 추가 돼요.",
   "solution": "A 대 B. 수평이면 C가 가짜이고, A 대 C를 재서 무거운지 가벼운지 판단. 기울면(A가 무거우면) A 대 C를 잰다: 기울면 A가 무거운 가짜, 수평이면 B가 가벼운 가짜."
  },
  {
   "stage": 9,
   "difficulty": "보통",
   "coins": 4,
   "oddType": "unknown",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 2,
   "prompt": "금화 4개 중 무게가 다른 가짜 1개. 무거운지 가벼운지는 몰라도 돼요. 어느 것인지만 2번 안에 찾으세요.",
   "hint": "무거운지 가벼운지 판단할 필요가 없으면 마지막 1개는 재지 않아도 될 수 있어요.",
   "solution": "A 대 B. 수평이면 A 대 C를 재서 기울면 C, 수평이면 D가 가짜. 기울면 A 대 C를 재서 기울면 A, 수평이면 B가 가짜."
  },
  {
   "stage": 10,
   "difficulty": "어려움",
   "coins": 4,
   "oddType": "unknown",
   "goal": "findAndType",
   "referenceCoins": 1,
   "maxWeighings": 2,
   "prompt": "금화 4개 중 가짜 1개(무거운지 가벼운지 모름). 대신 진짜임이 확실한 기준 금화 1개를 줄게요. 가짜와 그 종류까지 2번 안에 맞혀 보세요.",
   "hint": "기준 금화를 저울에 섞어 올리면 양쪽 개수가 달라도 균형을 맞출 수 있어요.",
   "solution": "A+B 대 C+기준. 수평이면 D가 가짜이고 D 대 기준으로 종류 판별. 왼쪽이 무거우면 A 대 B를 재서 기울면 내려간 쪽이 무거운 가짜, 수평이면 C가 가벼운 가짜 (반대도 같은 방식)."
  },
  {
   "stage": 11,
   "difficulty": "어려움",
   "coins": 12,
   "oddType": "unknown",
   "goal": "findAndType",
   "referenceCoins": 0,
   "maxWeighings": 3,
   "prompt": "전설의 문제! 금화 12개 중 가짜 1개(무거운지 가벼운지 모름). 저울 3번 안에 가짜와 종류를 모두 맞혀 보세요.",
   "hint": "첫 측정은 4개 대 4개. 기울었다면 다음엔 몇 개를 저울 반대편으로 옮겨 보세요.",
   "solution": "1~4 대 5~8. 수평이면 9~12 중 가짜: 9,10,11 대 진짜 1,2,3으로 종류와 묶음을 정하고 마지막에 1 대 1. 왼쪽이 무거우면 1,2,5 대 3,6,9: 수평이면 4(무거움)/7·8(가벼움) 중 7 대 8; 왼쪽이 무거우면 1·2(무거움)/6(가벼움) 중 1 대 2; 오른쪽이 무거우면 3(무거움)/5(가벼움) 중 3 대 9."
  },
  {
   "stage": 12,
   "difficulty": "어려움",
   "coins": 13,
   "oddType": "unknown",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 3,
   "prompt": "금화가 13개로 늘었어요. 가짜가 어느 것인지만 3번 안에 찾아내세요. (종류는 몰라도 돼요)",
   "hint": "12개 문제와 같은 출발점에서 시작하되, 마지막 1개는 끝까지 저울에 올리지 않아도 돼요.",
   "solution": "1~4 대 5~8. 기울면 12개 문제와 똑같이 푼다. 수평이면 9,10,11 대 진짜 1,2,3: 기울면 세 개 중 1 대 1로 찾고, 수평이면 12 대 진짜 1을 재서 기울면 12, 수평이면 13이 가짜."
  },
  {
   "stage": 13,
   "difficulty": "최고난도",
   "coins": 13,
   "oddType": "unknown",
   "goal": "findAndType",
   "referenceCoins": 1,
   "maxWeighings": 3,
   "prompt": "금화 13개 + 기준 금화 1개. 가짜와 그 종류까지 3번 안에 맞혀야 해요.",
   "hint": "첫 측정에 기준 금화를 넣으면 한 번에 저울에 올릴 수 있는 의심 금화가 늘어나요.",
   "solution": "의심 금화 5개 대 의심 금화 4개+기준 금화로 시작한다. 수평이면 남은 4개를 진짜 기준 추와 함께 스테이지 10 방식으로 2번 안에 푼다. 기울면 남은 9가지 경우(무거울 수 있는 쪽 + 가벼울 수 있는 쪽)를 매번 3가지씩 나누도록 금화를 옮겨 잰다."
  },
  {
   "stage": 14,
   "difficulty": "보스",
   "coins": 81,
   "oddType": "heavy",
   "goal": "find",
   "referenceCoins": 0,
   "maxWeighings": 4,
   "prompt": "해적선의 금화 81개! 무거운 가짜 1개를 저울 4번 안에 찾아라.",
   "hint": "81 = 3 × 3 × 3 × 3",
   "solution": "27 대 27 → 9 대 9 → 3 대 3 → 1 대 1. 매번 내려간 쪽(수평이면 남겨 둔 묶음)으로 좁힌다."
  },
  {
   "stage": 15,
   "difficulty": "최종 보스",
   "coins": 39,
   "oddType": "unknown",
   "goal": "findAndType",
   "referenceCoins": 0,
   "maxWeighings": 4,
   "prompt": "최종 보스! 금화 39개 중 가짜 1개(무거운지 가벼운지 모름). 저울 4번으로 가짜와 종류를 모두 밝혀라.",
   "hint": "첫 측정은 13개 대 13개. 수평이면 스테이지 13(기준 금화가 생긴 13개 문제)이 돼요.",
   "solution": "13 대 13. 수평이면 남은 13개는 진짜 26개를 기준으로 3번 안에 푼다. 기울면 의심 26개(무거울 수 있는 13 + 가벼울 수 있는 13)를 9·9·8가지 경우로 나누도록 옮기기를 반복한다."
  }
 ]
};
