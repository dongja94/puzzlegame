// 천칭 저울 stage list for /api/stages/balance (ids "stage<N>" like Android, so records sync as balance_<id>).
import { stages, difficulties, title } from './balance-model.js';

export function stageList() {
  const all = stages();
  return {
    title: title(),
    rules: '정해진 횟수만 저울을 써서 무게가 다른 가짜 금화를 찾아내세요. 찍으면 안 돼요 — 저울 결과만으로 확실할 때 맞혀야 정답이에요.',
    groups: difficulties().map((d) => ({
      title: d,
      stages: all.filter((s) => s.difficulty === d).map((s) => ({
        id: s.id,
        title: `스테이지 ${s.stage} · 금화 ${s.coins}개${s.referenceCoins > 0 ? ` + 기준 ${s.referenceCoins}개` : ''} · 저울 ${s.maxWeighings}번`,
        info: s.prompt,
      })),
    })),
  };
}
