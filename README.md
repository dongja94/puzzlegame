# 미니 퍼즐 (Mini Puzzle)

카드 솔리테어 5종, 스도쿠, 창고 정리(상자 밀기), 강 건너기, 천칭 저울, 주차장 탈출, 칠교 맞추기, 조각 채우기, 화살표 탈출, 한붓그리기, 블록 줄 지우기를 모은 안드로이드 앱과 문제 생성 서버입니다.

| 게임 | 문제 출처 | 초급 / 중급 / 고급 |
|---|---|---|
| 클론다이크 | 서버 | 1장 넘기기(자동 풀이 검증 배치) / 1장 넘기기 / 3장 넘기기 |
| 스파이더 | 서버 | 1무늬 / 2무늬 / 4무늬 |
| 프리셀 | 서버 | 프리셀 4칸 / 3칸 / 2칸 (모두 솔버로 풀이 가능 검증) |
| 피라미드 | 서버 | 덱 무제한 / 3회 / 2회 (풀이 가능 검증) |
| 트라이픽스 | 서버 | K↔A 연결 / 연결 없음 / 수읽기 필요 배치 (풀이 가능 검증) |
| 스도쿠 | 서버 | 힌트 36개 이상 / 30개 안팎 / 27개 이하 (유일해 보장, 풀이 기법으로 난이도 판정) |
| 창고 정리 | 서버 | 상자 2 / 3 / 4개 (최소 밀기 횟수 계산) |
| 강 건너기 | 앱 내장 | 쉬움 5 · 보통 6 · 어려움 7, 총 18문제 (BFS 솔버로 힌트 / 최소 횟수 / 불가능 판정) |
| 주차장 탈출 | 기기 생성 | 6×6 차 9대 / 7×7 14대 / 8×8 20대 (역순 배치로 풀이 보장) |
| 칠교 맞추기 | 앱 내장 | 일곱 조각으로 도형 채우기 · 안내선 있는 기본 도형 / 기본 도형 / 사물 실루엣 |
| 조각 채우기 | 기기 생성 | 블록 조각을 돌려 사각형·삼각형 판 채우기 (판을 나눠 만들어 풀이 보장) |
| 화살표 탈출 | 기기 생성 | 6×6 실수 무제한 / 8×8 실수 5 / 10×10 실수 3 (역순 배치로 풀이 보장) |
| 한붓그리기 | 기기 생성 | 5×5 20칸+ / 7×7 40칸+ / 9×9 65칸+ (해밀턴 경로 탐색으로 풀이 보장) |
| 블록 줄 지우기 | 기기 생성 | 목표 1,500 / 3,000 / 5,000점 (고급은 시작 돌 6칸, 최고 점수 저장) |

## 구성

```
server/   Node.js 문제 생성 서버 (외부 라이브러리 없음)
app/      Kotlin + Jetpack Compose 안드로이드 앱 (minSdk 26)
```

## 1. 서버 실행

```bash
cd server
node index.js          # http://0.0.0.0:8080
npm test               # 생성기 자체 검증 (스도쿠 유일해, 소코반 최소 밀기 횟수 재계산 등)
```

API

```
GET  /api/health
GET  /api/puzzle/{sudoku|sokoban|klondike|spider|freecell|pyramid|tripeaks|parking|tangram|arrow|oneline|blocks|poly}?level=easy|medium|hard[&seed=N]
GET  /api/stages/{river|balance}     문제 목록 게임의 목록
GET  /auth/sso/start?return=/…      웹 로그인 시작 (Begent SSO) → /auth/sso/callback 에서 쿠키 세션 발급
POST /api/auth/sso/exchange          앱 로그인: {code, code_verifier, redirect_uri} → {token, user}
GET  /api/me                         {user} (로그인 안 했으면 {user:null})
POST /api/records/sync               {add:{키: 늘어난 횟수}} → {records:{키: 계정 합계}}  (Bearer 또는 쿠키 + x-mp-csrf 헤더)
POST /auth/logout                    세션 삭제, SSO 로그아웃 주소 반환
POST /auth/sso/webhook               SSO 알림 (탈퇴 시 계정·기록 삭제)
```

### 웹앱

`server/web/` (빌드 도구 없음, ES 모듈). <https://game.begentgroup.com> 에서 앱의 15개 게임을 모두 할 수 있습니다. 게임 모듈 규약은 `server/web/games/README.md`.

- 주차장 탈출·칠교·화살표·한붓그리기·블록·조각 채우기는 생성기를 JS로 옮긴 `server/web/games/<게임>-gen.js` 를 서버가 시작할 때 읽어 `/api/puzzle/<게임>` 으로 내줍니다 (같은 seed → 같은 문제).
- 강 건너기·천칭 저울은 `/api/stages/{river|balance}` 로 문제 목록을 내주고, 기록 키(`river_<id>`, `balance_<id>`)가 앱과 같아 동기화됩니다.

### 로그인과 클리어 기록 동기화

- Begent SSO(<https://sso.begentgroup.com>, client `puzzlegame`)로 로그인합니다. 웹은 서버가 OIDC 흐름을 처리해 쿠키 세션을, 앱은 Custom Tabs(`com.minipuzzle.app:/oauth/callback`) → `/api/auth/sso/exchange` 로 토큰을 받습니다.
- 클리어 기록은 키별 횟수입니다: `sudoku_easy`, `klondike_hard` … (클리어 개수), `river_<퍼즐>`·`river_<퍼즐>_best`, `balance_<스테이지>` (깬 판). 기기에 먼저 저장하고, 아직 올리지 않은 횟수만 서버에 더한 뒤 계정 합계를 받아 옵니다. 그래서 로그인 전에 깬 기록도 첫 로그인 때 계정에 합쳐지고, 여러 기기에서 깬 횟수가 모두 더해집니다.
- 서버 데이터: SQLite `/data/puzzle.db` (Docker 볼륨 `puzzlegame_puzzle-data`). SSO 비밀값은 서버의 `/opt/puzzlegame/.env` 에만 있습니다.
- 테스트: `cd server && npm test` (생성기 자체 검증 + 가짜 SSO 로 로그인·동기화·웹훅 전체 흐름 + 웹 게임 규칙)

`seed`를 주면 같은 문제를 다시 받을 수 있습니다. 서버는 게임/난이도별로 몇 개씩 미리 만들어 두어 바로 응답합니다.

## 2. 앱 빌드 / 설치

Android Studio에서 이 폴더를 열고 실행하거나, 명령줄에서:

```bash
./gradlew :app:assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:installDebug         # 연결된 기기/에뮬레이터에 설치
./gradlew :app:testDebugUnitTest    # 강 건너기 최소 횟수 검증 + 카드 규칙 테스트
```

(JDK 17 이상 필요. Android Studio 내장 JDK를 쓰려면 `JAVA_HOME`을 `.../Android Studio/jbr`로 지정)

## 3. 서버 주소 설정

앱 첫 화면 오른쪽 위 ⚙️ 버튼에서 바꿀 수 있습니다.

- 운영 서버: `https://game.begentgroup.com` (기본값)
- 에뮬레이터에서 로컬 서버: `http://10.0.2.2:8080`
- 실제 휴대폰에서 로컬 서버: PC와 같은 Wi-Fi에 연결하고 `http://<PC의 IP>:8080` 입력
  (Windows에서 `ipconfig`로 IPv4 주소 확인, 방화벽에서 8080 포트 허용 필요)

## 조작 방법

- **카드 게임**: 카드를 눌러 선택하고, 옮길 곳을 누르면 이동합니다. 선택한 카드를 한 번 더 누르면 갈 수 있는 곳(파운데이션 우선)으로 자동 이동합니다.
- **스도쿠**: 칸 선택 후 숫자 입력. 메모 모드, 지우기, 되돌리기, 힌트를 쓸 수 있습니다.
- **창고 정리**: 화면을 밀거나 방향 버튼으로 움직입니다.
- **강 건너기**: 인물을 눌러 배에 태우고 '출발'. 힌트는 현재 상태에서 최적의 다음 수를 알려 줍니다. 함정 문제는 '불가능해요!' 버튼으로 답합니다.

## 강 건너기 퍼즐 목록

최소 횟수는 앱의 솔버(`RiverSolver`)가 계산하며, `RiverSolverTest`가 아래 값과 일치하는지 검사합니다.

| 난이도 | 퍼즐 | 최소 |
|---|---|---|
| 쉬움 | 농부·늑대·염소·양배추 | 7회 |
| 쉬움 | 선교사 2·식인종 2 | 5회 |
| 쉬움 | 농부·개·고양이·쥐·치즈 (배: 농부+2) | 3회 |
| 쉬움 | 함정: 같은 조건, 배: 농부+1 | 불가능 |
| 쉬움 | 몸무게 제한 (80·60·40·40kg, 100kg) | 7회 |
| 보통 | 선교사 3·식인종 3 | 11회 |
| 보통 | 노 젓는 식인종은 1명뿐 | 13회 |
| 보통 | 질투하는 남편 3쌍 | 11회 |
| 보통 | 군인 3명과 소년 2명 | 13회 |
| 보통 | 손전등 다리 (1·2·5·10분) | 17분 |
| 보통 | 손전등 다리 (1·2·5·8분, 15분 제한) | 15분 |
| 어려움 | 선교사 4·식인종 4, 배 3명 | 9회 |
| 어려움 | 함정: 선교사 4·식인종 4, 배 2명 | 불가능 |
| 어려움 | 선교사 5·식인종 5, 배 3명 | 11회 |
| 어려움 | 손전등 다리 (1·3·6·8·12초, 30초 제한) | 29초 |
| 어려움 | 질투하는 남편 4쌍, 배 3명 | 9회 |
| 어려움 | 가족과 경찰·도둑 | 17회 |
| 어려움 | 함정: 질투하는 남편 4쌍, 배 2명 | 불가능 |

새 퍼즐은 `app/src/main/java/com/minipuzzle/app/river/RiverModel.kt`의 `RiverPuzzles.all`에 규칙 함수와 함께 추가하면 됩니다.

## 서버 배포 (game.begentgroup.com)

- 호스트: `ssh guest` → `/opt/puzzlegame` (Docker 컨테이너 `puzzlegame`, `127.0.0.1:8095` → 컨테이너 8080)
- nginx: `/etc/nginx/sites-available/game.begentgroup.com` (HTTP→HTTPS 리다이렉트, 443에서 8095로 프록시)
- 인증서: Let's Encrypt (certbot webroot `/var/www/game.begentgroup.com`, 자동 갱신 certbot.timer)
- 업데이트: `server/` 파일을 `/opt/puzzlegame`에 복사한 뒤 `docker compose up -d --build` (`.env` 는 덮어쓰지 않기)
