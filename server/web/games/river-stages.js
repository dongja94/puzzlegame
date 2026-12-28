// 강 건너기 stage list for /api/stages/river (ids are the Android ids, so records sync: river_<id>, river_<id>_best).
import { PUZZLES, LEVELS } from './river-model.js';

export function stageList() {
  return {
    rules: '조건을 지키며 모두 건너편으로 옮기세요. 인물을 눌러 배(다리)에 태우고 \'출발\'을 누르세요. 최소 횟수로 풀면 ★, 함정 문제는 \'불가능해요!\'로 답해요.',
    groups: LEVELS.map((lv) => ({
      title: lv.label,
      stages: PUZZLES.filter((p) => p.level === lv.key).map((p) => ({
        id: p.id,
        title: p.title,
        // emojis + story like the app's list; nothing that gives away whether it can be solved
        info: `${[...new Set(p.entities.map((e) => e.emoji))].slice(0, 3).join('')} ${p.story}`,
      })),
    })),
  };
}
