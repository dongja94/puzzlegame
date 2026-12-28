# 게임 모듈 규약 (웹앱)

각 게임은 `web/games/<key>.js` ES 모듈이고 빌드 도구·외부 라이브러리 없이 브라우저에서 바로 돈다.
`key` 는 서버 API 이름과 같다: `klondike spider freecell pyramid tripeaks sudoku sokoban`.

```js
export function mount(root, ctx) { ...; return () => { /* 정리: 타이머·window 리스너 해제 */ }; }
```

`ctx`
| 필드 | 설명 |
|---|---|
| `puzzle` | `GET /api/puzzle/<key>?level=` 응답 JSON (형식은 `server/lib/*.js` 생성기 참고) |
| `level` | `'easy' \| 'medium' \| 'hard'` |
| `saved` | 이전에 `onSave` 로 저장한 상태(이어서 하기) 또는 `null`. 맞지 않으면 무시하고 새로 시작 |
| `onSave(state)` | 상태가 바뀔 때마다 호출. JSON 으로 저장 가능한 값. (되돌리기 기록은 저장하지 않아도 됨) |
| `onWin(message?)` | 클리어하면 **한 번** 호출. 셸이 기록을 올리고 "완성!" 대화상자(새 문제/나가기)를 띄운다. message 예: `"02:31 만에 풀었어요.\n이동 54회"` |
| `onNewGame()` | 게임 안에서 새 문제를 원할 때 (보통 필요 없음: 상단 바에 "새 문제" 버튼이 있다) |
| `setSubtitle(text)` | 상단 바 부제목: `"<난이도> · text"` (예: 시간·이동 수) |

- `root` 는 상단 바 아래 남은 영역 전체(세로 flex). 판 + 아래 버튼 줄(`<div class="actions">` 안의 `<button class="btn">`)을 그린다.
- 화면 크기(휴대폰 세로 360px ~ PC 넓은 창)에 맞게 판 크기를 계산한다. 창 크기 변경에 반응한다.
- 공통 도우미: `import { el, toast, dialog } from '../ui.js'`. 색은 `style.css` 의 CSS 변수(`--felt`, `--card-red` …).
- 게임 규칙은 안드로이드 앱 구현(`app/src/main/java/com/minipuzzle/app/...`)과 같게 한다. 규칙 부분은 DOM 과 분리한 순수 함수로 두고(`games/<key>-rules.js` 등) `server/test/web-*.test.mjs` 에서 node 로 검사한다.

## 기기 생성 게임을 서버 생성으로 (parking tangram arrow oneline blocks poly)

- `games/<key>-gen.js`: 순수 ES 모듈. `export function generate(level, seed)` → 문제 JSON. **같은 seed 면 같은 문제** (Math.random 금지, seed 로 만든 PRNG 사용).
  서버가 시작할 때 이 파일을 자동으로 읽어 `/api/puzzle/<key>?level=` 로 내준다(미리 몇 개 만들어 둠). 웹 화면은 다른 게임처럼 서버에서 받는다.
- 문제 JSON 형식은 안드로이드 `LocalGenerator.generate` 출력과 같게 한다(같은 형식이면 나중에 앱도 서버에서 받을 수 있다).
- 생성 한 번은 서버에서 수 초 안에 끝나야 한다(어려움도). 풀이 가능 보장 방식은 안드로이드와 같다.
- `blocks` 처럼 목표를 넘긴 뒤에도 계속하는 게임은 `onWin(message, { keepPlaying: true })` → 대화상자에 "계속하기".

## 문제 목록 게임 (river balance)

- `games/<key>-stages.js`: 순수 ES 모듈. `export function stageList()` →
  `{ rules?, groups: [{ title, stages: [{ id, title, info? }] }] }`. 서버가 `/api/stages/<key>` 로 내준다. id 는 안드로이드와 같게(river: `fwgc` 등, balance: `stage1` …) — 기록 키가 `river_<id>`, `river_<id>_best`, `balance_<id>` 라 앱과 동기화된다.
- `games/<key>.js`: `mount(root, ctx)`; ctx = `{ stageId, stage, onWin(message, { best?, title? }), onBack, openStage(id), setSubtitle }`.
  셸이 목록 화면(✓ 클리어, ★ best)과 "다음 문제"를 처리한다. river 는 최소 횟수로 풀면 `best: true`.
