// 강 건너기 — puzzles, rules and solver (pure; port of the Android RiverModel.kt).
// State: mask (bit i set = entity i is on the far side) + which side the boat / torch is on.

export const LEVELS = [
  { key: 'EASY', label: '쉬움' },
  { key: 'NORMAL', label: '보통' },
  { key: 'HARD', label: '어려움' },
];

/** Picks the right Korean particle depending on whether the word ends with a final consonant. */
export function josa(word, withBatchim, without) {
  const ch = word[word.length - 1];
  if (!ch) return without;
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return /[0-9]/.test(ch) && '013678'.includes(ch) ? withBatchim : without;
  return (code - 0xac00) % 28 !== 0 ? withBatchim : without;
}

const E = (name, emoji, o = {}) => ({ name, emoji, tag: '', pair: -1, weight: 0, canRow: true, time: 0, ...o });

export function label(e) {
  if (e.time > 0) return `${e.name} ${e.time}`;
  if (e.weight > 0) return `${e.name} ${e.weight}kg`;
  return e.name;
}

const bitCount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

function makePuzzle(d) {
  const p = {
    capacity: 2, maxWeight: null, mode: 'BOAT', timeLimit: null, timeUnit: '분', rulesOnBoat: false,
    boatRule: null, groupRule: () => null, ...d,
  };
  p.n = p.entities.length;
  p.full = (1 << p.n) - 1;
  p.isBridge = p.mode === 'BRIDGE';
  p.startBank = p.isBridge ? '출발 쪽' : '이쪽 강가';
  p.endBank = p.isBridge ? '건너편' : '건너편 강가';
  p.vehicle = p.isBridge ? '🔦' : '⛵';
  return p;
}

export function members(p, mask) { return p.entities.filter((_, i) => mask & (1 << i)); }

/** Structural boat problems: these simply prevent departing. */
export function boatProblem(p, group) {
  const g = members(p, group);
  if (!g.length) return p.isBridge ? '건널 사람을 골라 주세요' : '배에 아무도 타지 않았어요';
  if (g.length > p.capacity) return p.isBridge ? `다리에는 ${p.capacity}명까지만 올라갈 수 있어요` : `배에는 ${p.capacity}명(개)까지만 탈 수 있어요`;
  if (!p.isBridge && !g.some((e) => e.canRow)) return '노를 저을 수 있는 사람이 배에 없어요';
  const w = g.reduce((s, e) => s + e.weight, 0);
  if (p.maxWeight != null && w > p.maxWeight) return `무게 초과! (${w}kg > ${p.maxWeight}kg)`;
  if (p.boatRule) { const r = p.boatRule(g); if (r) return r; }
  return null;
}

/** Rule violations: something bad happens (game over unless undone). */
export function violation(p, mask, group) {
  if (p.rulesOnBoat) { const r = p.groupRule(members(p, group)); if (r) return `배 위에서 · ${r}`; }
  const newMask = mask ^ group;
  let r = p.groupRule(members(p, p.full & ~newMask));
  if (r) return `${p.startBank} · ${r}`;
  r = p.groupRule(members(p, newMask));
  if (r) return `${p.endBank} · ${r}`;
  return null;
}

export function cost(p, group) { return p.isBridge ? Math.max(...members(p, group).map((e) => e.time)) : 1; }

/** Valid groups that can cross from the current side. */
export function moves(p, mask, boatRight) {
  const side = boatRight ? mask : p.full & ~mask;
  const out = [];
  for (let g = side; g > 0; g = (g - 1) & side) {
    if (bitCount(g) <= p.capacity && boatProblem(p, g) == null && violation(p, mask, g) == null) out.push(g);
  }
  return out;
}

/** Fewest crossings (boat puzzles) or least time (bridge puzzles) from the given state: {steps, moves, cost} or null. */
export function solve(p, startMask = 0, startRight = false) {
  const states = 1 << (p.n + 1);
  const dist = new Array(states).fill(Infinity);
  const prev = new Int32Array(states).fill(-1);
  const prevGroup = new Int32Array(states);
  const key = (mask, right) => (mask << 1) | (right ? 1 : 0);
  const start = key(startMask, startRight);
  dist[start] = 0;
  const open = [start]; // tiny state space: a linear-scan priority queue is plenty
  const done = new Uint8Array(states);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const k = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (done[k]) continue;
    done[k] = 1;
    const mask = k >> 1;
    const right = (k & 1) === 1;
    if (mask === p.full) {
      const steps = [];
      for (let cur = k; cur !== start; cur = prev[cur]) steps.push(prevGroup[cur]);
      steps.reverse();
      return { steps, moves: steps.length, cost: dist[k] };
    }
    for (const g of moves(p, mask, right)) {
      const nk = key(mask ^ g, !right);
      const nd = dist[k] + cost(p, g);
      if (nd < dist[nk]) {
        dist[nk] = nd;
        prev[nk] = k;
        prevGroup[nk] = g;
        open.push(nk);
      }
    }
  }
  return null;
}

/** A puzzle is solvable when a solution exists (and fits within the time limit, if any). */
export function optimum(p) {
  const s = solve(p);
  if (!s) return null;
  if (p.timeLimit != null && s.cost > p.timeLimit) return null;
  return s;
}

/**
 * Applies one crossing. Returns { error } when the boat may not leave, otherwise the next state plus
 * a failure message when a rule is broken or the time limit passes.
 */
export function cross(p, s, boat) {
  const problem = boatProblem(p, boat);
  if (problem) return { error: problem };
  const v = violation(p, s.mask, boat);
  const next = { mask: s.mask ^ boat, boatRight: !s.boatRight, moves: s.moves + 1, time: s.time + cost(p, boat) };
  let failure = v;
  if (!failure && p.timeLimit != null && next.time > p.timeLimit) {
    failure = `시간 초과! ${next.time}${p.timeUnit}가 걸렸어요. (제한 ${p.timeLimit}${p.timeUnit})`;
  }
  return { next, failure };
}

export const initialState = () => ({ mask: 0, boatRight: false, moves: 0, time: 0 });

// ---------------------------------------------------------------------------
// Puzzle collection
// ---------------------------------------------------------------------------
function farmerChain(eats) {
  return (g) => {
    if (g.some((e) => e.tag === 'farmer')) return null;
    const hit = eats.find(([a, b]) => g.some((e) => e.name === a) && g.some((e) => e.name === b));
    return hit ? `농부가 없는 사이 ${hit[0]}${josa(hit[0], '이', '가')} ${hit[1]}${josa(hit[1], '을', '를')} 먹었어요!` : null;
  };
}

function missionaryRule(g) {
  const m = g.filter((e) => e.tag === 'M').length;
  const c = g.filter((e) => e.tag === 'C').length;
  return m > 0 && c > m ? `식인종(${c})이 선교사(${m})보다 많아졌어요!` : null;
}

function jealousRule(g) {
  for (const w of g.filter((e) => e.tag === 'W')) {
    const husbandHere = g.some((e) => e.tag === 'H' && e.pair === w.pair);
    const otherMan = g.find((e) => e.tag === 'H' && e.pair !== w.pair);
    if (!husbandHere && otherMan) return `${w.name}${josa(w.name, '이', '가')} 남편 없이 ${otherMan.name}와(과) 함께 있어요!`;
  }
  return null;
}

const mc = (m, c, rowingCannibals = c) => [
  ...Array.from({ length: m }, (_, i) => E(`선교사${i + 1}`, '🧑‍🦳', { tag: 'M' })),
  ...Array.from({ length: c }, (_, i) => E(`식인종${i + 1}`, '👹', { tag: 'C', canRow: i < rowingCannibals })),
];

const couples = (n) => ['A', 'B', 'C', 'D'].slice(0, n).flatMap((x, i) => [
  E(`남편${x}`, '🤵', { tag: 'H', pair: i }), E(`아내${x}`, '👰', { tag: 'W', pair: i }),
]);

const farmerSet = (...items) => [E('농부', '👨‍🌾', { tag: 'farmer' }), ...items.map(([n, e]) => E(n, e, { canRow: false }))];

const dogCatMouse = () => farmerSet(['개', '🐕'], ['고양이', '🐈'], ['쥐', '🐁'], ['치즈', '🧀']);
const dogCatMouseRule = farmerChain([['개', '고양이'], ['고양이', '쥐'], ['쥐', '치즈']]);

export const PUZZLES = [
  // ----------------------------- 쉬움 -----------------------------
  {
    id: 'fwgc', title: '농부·늑대·염소·양배추', level: 'EASY',
    story: '농부가 늑대, 염소, 양배추를 데리고 강을 건너야 해요.',
    rules: ['배에는 농부와 물건 하나만 탈 수 있어요.', '노는 농부만 저을 수 있어요.', '농부가 없으면 늑대는 염소를, 염소는 양배추를 먹어요.'],
    entities: farmerSet(['늑대', '🐺'], ['염소', '🐐'], ['양배추', '🥬']),
    capacity: 2, groupRule: farmerChain([['늑대', '염소'], ['염소', '양배추']]), expected: 7,
  },
  {
    id: 'mc2', title: '선교사 2·식인종 2', level: 'EASY',
    story: '원조 퍼즐의 연습판이에요. 선교사 2명과 식인종 2명이 강을 건너요.',
    rules: ['배에는 2명까지 타요.', '어느 강가에서든 식인종이 선교사보다 많으면 안 돼요. (선교사가 없으면 괜찮아요)'],
    entities: mc(2, 2), capacity: 2, groupRule: missionaryRule, expected: 5,
  },
  {
    id: 'dogcat3', title: '농부·개·고양이·쥐·치즈', level: 'EASY',
    story: '농부가 개, 고양이, 쥐, 치즈를 건너편으로 옮겨야 해요.',
    rules: ['배에는 농부와 동물이나 물건 2개까지 탈 수 있어요.', '농부가 없으면 개는 고양이를, 고양이는 쥐를, 쥐는 치즈를 먹어요.'],
    entities: dogCatMouse(), capacity: 3, groupRule: dogCatMouseRule, expected: 3,
  },
  {
    id: 'dogcat2', title: '함정: 농부·개·고양이·쥐·치즈', level: 'EASY',
    story: '같은 조건인데 배가 더 작아졌어요. 정말 건널 수 있을까요?',
    rules: ['배에는 농부와 1개만 탈 수 있어요.', '농부가 없으면 개는 고양이를, 고양이는 쥐를, 쥐는 치즈를 먹어요.', "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."],
    entities: dogCatMouse(), capacity: 2, groupRule: dogCatMouseRule, expected: null,
  },
  {
    id: 'weight', title: '몸무게 제한', level: 'EASY',
    story: '가족 넷이 작은 보트로 강을 건너요.',
    rules: ['아빠 80kg, 엄마 60kg, 아이 둘은 각 40kg이에요.', '배는 100kg까지만 실을 수 있어요.', '누구나 노를 저을 수 있어요.'],
    entities: [E('아빠', '👨', { weight: 80 }), E('엄마', '👩', { weight: 60 }), E('아이1', '👦', { weight: 40 }), E('아이2', '👧', { weight: 40 })],
    capacity: 4, maxWeight: 100, expected: 7,
  },
  // ----------------------------- 보통 -----------------------------
  {
    id: 'mc3', title: '선교사 3·식인종 3 (원조)', level: 'NORMAL',
    story: '가장 유명한 강 건너기 퍼즐이에요.',
    rules: ['배에는 2명까지 타요.', '어느 강가에서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)'],
    entities: mc(3, 3), capacity: 2, groupRule: missionaryRule, expected: 11,
  },
  {
    id: 'mc3row', title: '노 젓는 식인종은 1명뿐', level: 'NORMAL',
    story: '원조와 규칙이 같지만, 식인종 중 1명만 노를 저을 줄 알아요.',
    rules: ['배에는 2명까지 타요.', '선교사는 모두 노를 저을 수 있고, 식인종은 식인종1만 저을 수 있어요.', '어느 강가에서든 선교사보다 식인종이 많으면 안 돼요.'],
    entities: mc(3, 3, 1), capacity: 2, groupRule: missionaryRule, expected: 13,
  },
  {
    id: 'jealous3', title: '질투하는 남편 3쌍', level: 'NORMAL',
    story: '세 쌍의 부부가 강을 건너요.',
    rules: ['배에는 2명까지 타요.', '아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요.', '배 위에서도 마찬가지예요.'],
    entities: couples(3), capacity: 2, rulesOnBoat: true, groupRule: jealousRule, expected: 11,
  },
  {
    id: 'soldiers', title: '군인 3명과 소년 2명', level: 'NORMAL',
    story: '군인들이 소년들의 작은 배를 빌려 강을 건너요.',
    rules: ['배에는 소년 2명이 함께 타거나, 소년 1명 또는 어른 1명만 탈 수 있어요.', '누구나 노를 저을 수 있어요.'],
    entities: [
      ...Array.from({ length: 3 }, (_, i) => E(`군인${i + 1}`, '💂', { tag: 'S' })),
      ...Array.from({ length: 2 }, (_, i) => E(`소년${i + 1}`, '👦', { tag: 'B' })),
    ],
    capacity: 2,
    boatRule: (g) => (g.some((e) => e.tag === 'S') && g.length > 1 ? '어른은 혼자만 탈 수 있어요' : null),
    expected: 13,
  },
  {
    id: 'torch4', title: '손전등 다리 건너기', level: 'NORMAL',
    story: '캄캄한 밤, 네 사람이 낡은 다리를 건너야 해요.',
    rules: ['각자 1·2·5·10분이 걸려요.', '다리에는 2명까지 올라갈 수 있고, 손전등은 하나뿐이라 건널 때 꼭 가져가야 해요.', '함께 건널 때는 느린 사람 속도에 맞춰요.', '17분 안에 모두 건너세요.'],
    entities: [E('민수', '🧒', { time: 1 }), E('지혜', '👧', { time: 2 }), E('아빠', '👨', { time: 5 }), E('할머니', '👵', { time: 10 })],
    capacity: 2, mode: 'BRIDGE', timeLimit: 17, expected: 17,
  },
  {
    id: 'torch4b', title: '손전등 다리 (15분)', level: 'NORMAL',
    story: '이번엔 1·2·5·8분 걸리는 네 사람이에요.',
    rules: ['다리에는 2명까지, 손전등은 하나뿐이에요.', '함께 건널 때는 느린 사람 속도에 맞춰요.', '15분 안에 모두 건너세요.'],
    entities: [E('하나', '🧒', { time: 1 }), E('두리', '👧', { time: 2 }), E('오빠', '🧑', { time: 5 }), E('삼촌', '👨', { time: 8 })],
    capacity: 2, mode: 'BRIDGE', timeLimit: 15, expected: 15,
  },
  // ----------------------------- 어려움 -----------------------------
  {
    id: 'mc4b3', title: '선교사 4·식인종 4, 배 3명', level: 'HARD',
    story: '인원이 늘어난 대신 배도 커졌어요.',
    rules: ['배에는 3명까지 타요.', '강가와 배 위 어디서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)'],
    entities: mc(4, 4), capacity: 3, rulesOnBoat: true, groupRule: missionaryRule, expected: 9,
  },
  {
    id: 'mc4b2', title: '함정: 선교사 4·식인종 4, 배 2명', level: 'HARD',
    story: '배가 2명짜리라면 어떨까요?',
    rules: ['배에는 2명까지 타요.', '어느 강가에서든 선교사보다 식인종이 많으면 안 돼요.', "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."],
    entities: mc(4, 4), capacity: 2, groupRule: missionaryRule, expected: null,
  },
  {
    id: 'mc5b3', title: '선교사 5·식인종 5, 배 3명', level: 'HARD',
    story: '열 명이 3인승 배 하나로 건너요.',
    rules: ['배에는 3명까지 타요.', '강가와 배 위 어디서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)'],
    entities: mc(5, 5), capacity: 3, rulesOnBoat: true, groupRule: missionaryRule, expected: 11,
  },
  {
    id: 'torch5', title: '손전등 다리 (30초 제한)', level: 'HARD',
    story: '다섯 사람이 30초 안에 모두 다리를 건너야 해요. 손전등 배터리가 30초 남았거든요!',
    rules: ['각자 1·3·6·8·12초가 걸려요.', '다리에는 2명까지, 손전등은 하나뿐이에요.', '함께 건널 때는 느린 사람 속도에 맞춰요.'],
    entities: [E('동생', '🧒', { time: 1 }), E('누나', '👧', { time: 3 }), E('엄마', '👩', { time: 6 }), E('아빠', '👨', { time: 8 }), E('할아버지', '👴', { time: 12 })],
    capacity: 2, mode: 'BRIDGE', timeLimit: 30, timeUnit: '초', expected: 29,
  },
  {
    id: 'jealous4', title: '질투하는 남편 4쌍, 배 3명', level: 'HARD',
    story: '네 쌍의 부부가 3인승 배로 건너요.',
    rules: ['배에는 3명까지 타요.', '아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요.', '배 위에서도 마찬가지예요.'],
    entities: couples(4), capacity: 3, rulesOnBoat: true, groupRule: jealousRule, expected: 9,
  },
  {
    id: 'family', title: '가족과 경찰·도둑', level: 'HARD',
    story: '아빠, 엄마, 아들 둘, 딸 둘, 그리고 도둑을 호송하는 경찰이 강을 건너요.',
    rules: [
      '배에는 2명까지 타고, 노는 아빠·엄마·경찰만 저을 수 있어요.',
      '엄마가 없으면 아빠가 딸을 혼내요.',
      '아빠가 없으면 엄마가 아들을 혼내요.',
      '경찰이 없으면 도둑이 다른 사람을 해쳐요.',
      '이 규칙들은 배 위에서도 똑같이 적용돼요.',
    ],
    entities: [
      E('아빠', '👨', { tag: 'dad' }), E('엄마', '👩', { tag: 'mom' }),
      E('아들1', '👦', { tag: 'son', canRow: false }), E('아들2', '👦', { tag: 'son', canRow: false }),
      E('딸1', '👧', { tag: 'daughter', canRow: false }), E('딸2', '👧', { tag: 'daughter', canRow: false }),
      E('경찰', '👮', { tag: 'police' }), E('도둑', '🦹', { tag: 'thief', canRow: false }),
    ],
    capacity: 2, rulesOnBoat: true,
    groupRule: (g) => {
      const has = (t) => g.some((e) => e.tag === t);
      if (has('thief') && !has('police') && g.length > 1) return '경찰이 없는 사이 도둑이 가족을 해쳤어요!';
      if (has('dad') && !has('mom') && has('daughter')) return '엄마가 없는 사이 아빠가 딸을 혼냈어요!';
      if (has('mom') && !has('dad') && has('son')) return '아빠가 없는 사이 엄마가 아들을 혼냈어요!';
      return null;
    },
    expected: 17,
  },
  {
    id: 'jealous4b2', title: '함정: 질투하는 남편 4쌍, 배 2명', level: 'HARD',
    story: '네 쌍의 부부인데 배는 2인승이에요.',
    rules: ['배에는 2명까지 타요.', '아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요. 배 위도 마찬가지예요.', "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."],
    entities: couples(4), capacity: 2, rulesOnBoat: true, groupRule: jealousRule, expected: null,
  },
].map(makePuzzle);

export function byId(id) { return PUZZLES.find((p) => p.id === id) || null; }
