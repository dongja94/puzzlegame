package com.minipuzzle.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Person
import android.net.Uri
import com.minipuzzle.app.core.Account
import com.minipuzzle.app.core.SsoLogin
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.cards.FreeCellScreen
import com.minipuzzle.app.cards.KlondikeScreen
import com.minipuzzle.app.cards.PyramidScreen
import com.minipuzzle.app.cards.SpiderScreen
import com.minipuzzle.app.cards.TriPeaksScreen
import com.minipuzzle.app.core.Api
import com.minipuzzle.app.core.GameType
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.core.LocalPuzzles
import com.minipuzzle.app.arrow.ArrowScreen
import com.minipuzzle.app.oneline.OneLineScreen
import com.minipuzzle.app.blocks.BlocksScreen
import com.minipuzzle.app.parking.ParkingScreen
import com.minipuzzle.app.poly.PolyScreen
import com.minipuzzle.app.tangram.TangramScreen
import com.minipuzzle.app.core.Prefs
import com.minipuzzle.app.core.SavedGame
import com.minipuzzle.app.core.SavedGames
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import com.minipuzzle.app.balance.BalanceListScreen
import com.minipuzzle.app.balance.BalancePlayScreen
import com.minipuzzle.app.river.RiverListScreen
import com.minipuzzle.app.river.RiverPlayScreen
import com.minipuzzle.app.sokoban.SokobanScreen
import com.minipuzzle.app.sudoku.SudokuScreen
import com.minipuzzle.app.ui.ErrorView
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.LoadingView
import com.minipuzzle.app.ui.PuzzleColors
import kotlinx.coroutines.launch
import org.json.JSONObject

sealed interface Screen {
    data object Home : Screen
    data class ChooseLevel(val game: GameType) : Screen
    data class Play(val game: GameType, val level: Level, val resume: SavedGame? = null) : Screen
    data object RiverList : Screen
    data class RiverPlay(val puzzleId: String) : Screen
    data object BalanceList : Screen
    data class BalancePlay(val stageId: String) : Screen
}

/** Callbacks every game screen receives. */
class GameCallbacks(
    val onBack: () -> Unit,
    val onNewGame: () -> Unit,
    val onWin: () -> Unit,
    /** Progress saved earlier for this very puzzle (when continuing a game), or null for a fresh start. */
    val saved: JSONObject? = null,
    /** Stores the current progress; the game screen calls it whenever its state changes (see AutoSave). */
    val onSave: (JSONObject) -> Unit = {},
) {
    /** Reads [saved] back with [decode]; a save that no longer fits the screen is ignored. */
    fun <T> restore(decode: (JSONObject) -> T): T? = saved?.let { runCatching { decode(it) }.getOrNull() }
}

@Composable
fun PuzzleApp() {
    val context = LocalContext.current
    val prefs = remember { Prefs(context) }
    val saves = remember { SavedGames(context) }
    val stack = remember { mutableStateListOf<Screen>(Screen.Home) }
    var showSettings by remember { mutableStateOf(false) }
    var showAccount by remember { mutableStateOf(false) }
    var localStats by remember { mutableIntStateOf(0) }
    // local clears and syncs (which replace the records with the account's totals) both refresh the record screens
    val statsVersion = localStats * 100_000 + Account.recordsVersion

    fun push(s: Screen) = stack.add(s)
    fun pop() {
        if (stack.size > 1) stack.removeAt(stack.lastIndex)
    }

    BackHandler(enabled = stack.size > 1) { pop() }

    when (val screen = stack.last()) {
        Screen.Home -> HomeScreen(
            onOpen = { game ->
                push(
                    when (game) {
                        GameType.RIVER -> Screen.RiverList
                        GameType.BALANCE -> Screen.BalanceList
                        else -> Screen.ChooseLevel(game)
                    },
                )
            },
            onSettings = { showSettings = true },
            onAccount = { showAccount = true },
        )
        is Screen.ChooseLevel -> key(statsVersion) {
            LevelScreen(
                screen.game, prefs, saves.load(screen.game),
                onBack = ::pop,
                onChoose = { push(Screen.Play(screen.game, it)) },
                onResume = { push(Screen.Play(screen.game, it.level, it)) },
            )
        }
        is Screen.Play -> ServerPuzzleScreen(
            game = screen.game,
            level = screen.level,
            prefs = prefs,
            saves = saves,
            resume = screen.resume,
            onBack = {
                pop()
                localStats++ // the level screen re-reads the saved game
            },
            onSettings = { showSettings = true },
            onWin = {
                prefs.addWin("${screen.game.key}_${screen.level.key}")
                Account.syncInBackground(prefs)
                localStats++
            },
        )
        Screen.RiverList -> key(statsVersion) {
            RiverListScreen(prefs, onBack = ::pop, onOpen = { push(Screen.RiverPlay(it)) })
        }
        is Screen.RiverPlay -> RiverPlayScreen(
            puzzleId = screen.puzzleId,
            onBack = ::pop,
            onSolved = { optimal ->
                prefs.addWin("river_${screen.puzzleId}")
                if (optimal) prefs.addWin("river_${screen.puzzleId}_best")
                Account.syncInBackground(prefs)
                localStats++
            },
            onOpenOther = { id ->
                pop()
                push(Screen.RiverPlay(id))
            },
        )
        Screen.BalanceList -> key(statsVersion) {
            BalanceListScreen(prefs, onBack = ::pop, onOpen = { push(Screen.BalancePlay(it)) })
        }
        is Screen.BalancePlay -> key(screen.stageId) {
            BalancePlayScreen(
                stageId = screen.stageId,
                onBack = ::pop,
                onSolved = {
                    prefs.addWin("balance_${screen.stageId}")
                    Account.syncInBackground(prefs)
                    localStats++
                },
                onOpenOther = { id ->
                    pop()
                    push(Screen.BalancePlay(id))
                },
            )
        }
    }

    if (showSettings) SettingsDialog(prefs) { showSettings = false }
    if (showAccount) AccountDialog(prefs) { showAccount = false }
}

@Composable
private fun HomeScreen(onOpen: (GameType) -> Unit, onSettings: () -> Unit, onAccount: () -> Unit) {
    Column(Modifier.fillMaxSize().background(PuzzleColors.Paper)) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(PuzzleColors.Navy)
                .statusBarsPadding()
                .padding(start = 20.dp, end = 8.dp, top = 18.dp, bottom = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("미니 퍼즐", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
                Text("카드 · 숫자 · 논리 퍼즐 모음", color = Color.White.copy(alpha = 0.75f), fontSize = 13.sp)
            }
            IconButton(onClick = onAccount) {
                Icon(
                    if (Account.userName != null) Icons.Filled.AccountCircle else Icons.Filled.Person,
                    contentDescription = "Begent 계정",
                    tint = Color.White,
                )
            }
            IconButton(onClick = onSettings) {
                Icon(Icons.Filled.Settings, contentDescription = "서버 설정", tint = Color.White)
            }
        }
        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            modifier = Modifier.navigationBarsPadding(),
            contentPadding = PaddingValues(14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(span = { GridItemSpan(2) }) { SectionTitle("솔리테어 카드 게임") }
            items(GameType.entries.filter { it.ordinal <= GameType.TRIPEAKS.ordinal }) { GameTile(it, onOpen) }
            item(span = { GridItemSpan(2) }) { SectionTitle("퍼즐") }
            items(GameType.entries.filter { it.ordinal > GameType.TRIPEAKS.ordinal && !it.local }) { GameTile(it, onOpen) }
            item(span = { GridItemSpan(2) }) { SectionTitle("탈출 · 조각 퍼즐") }
            items(GameType.entries.filter { it.local }) { GameTile(it, onOpen) }
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = PuzzleColors.Navy, modifier = Modifier.padding(top = 4.dp))
}

@Composable
private fun GameTile(game: GameType, onOpen: (GameType) -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().aspectRatio(1.55f).clickable { onOpen(game) },
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = game.color),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
    ) {
        Column(Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.SpaceBetween) {
            Text(game.icon, fontSize = 30.sp, color = Color.White)
            Column {
                Text(game.title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text(game.summary, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp, lineHeight = 15.sp)
            }
        }
    }
}

@Composable
private fun LevelScreen(
    game: GameType,
    prefs: Prefs,
    saved: SavedGame?,
    onBack: () -> Unit,
    onChoose: (Level) -> Unit,
    onResume: (SavedGame) -> Unit,
) {
    val sub = if (game.local) "난이도 선택 · 기기에서 새 문제를 만들어요" else "난이도 선택 · 서버에서 새 문제를 받아와요"
    GameScaffold(title = game.title, subtitle = sub, onBack = onBack) { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(game.icon, fontSize = 56.sp, modifier = Modifier.align(Alignment.CenterHorizontally))
            Text(rulesFor(game), fontSize = 14.sp, color = Color.DarkGray, lineHeight = 20.sp)
            Spacer(Modifier.height(4.dp))
            for ((i, level) in Level.entries.withIndex()) {
                val colors = listOf(PuzzleColors.Mint, PuzzleColors.Gold, PuzzleColors.Coral)
                Card(
                    modifier = Modifier.fillMaxWidth().clickable { onChoose(level) },
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                ) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.width(56.dp).height(56.dp).background(colors[i], RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) { Text(level.label, color = Color.White, fontWeight = FontWeight.Bold) }
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(game.levelInfo(level), fontSize = 14.sp)
                            Text(
                                "클리어 ${prefs.wins("${game.key}_${level.key}")}회",
                                fontSize = 12.sp,
                                color = Color.Gray,
                            )
                        }
                    }
                }
            }
            if (saved != null) {
                // the unfinished game of this type, whatever its level
                Card(
                    modifier = Modifier.fillMaxWidth().clickable { onResume(saved) },
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                ) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.width(56.dp).height(56.dp).background(PuzzleColors.Navy, RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) { Text("▶", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold) }
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text("이어서 하기", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            Text(
                                "${saved.level.label} · ${agoText(saved.savedAt)} 저장",
                                fontSize = 12.sp,
                                color = Color.Gray,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** "방금", "5분 전", "3시간 전", "2일 전" */
private fun agoText(at: Long): String {
    val min = (System.currentTimeMillis() - at) / 60_000
    return when {
        min < 1 -> "방금"
        min < 60 -> "${min}분 전"
        min < 60 * 24 -> "${min / 60}시간 전"
        else -> "${min / (60 * 24)}일 전"
    }
}

private fun rulesFor(game: GameType): String = when (game) {
    GameType.KLONDIKE -> "같은 무늬의 A부터 K까지 위쪽 4칸에 쌓으세요. 아래 7줄에서는 색을 번갈아 가며 숫자를 하나씩 낮춰 쌓고, 빈 줄에는 K만 놓을 수 있어요."
    GameType.SPIDER -> "K부터 A까지 같은 무늬로 이어지면 자동으로 치워져요. 8묶음을 모두 치우면 승리! 카드는 숫자가 하나 큰 카드 위에 무늬 상관없이 놓을 수 있지만, 묶음으로 옮기려면 같은 무늬여야 해요."
    GameType.FREECELL -> "모든 카드가 처음부터 공개돼요. 왼쪽 위 빈 칸(프리셀)에 카드를 잠시 보관하며, 색을 번갈아 숫자를 낮춰 쌓고 A부터 K까지 정리하세요."
    GameType.PYRAMID -> "합이 13이 되는 두 장을 골라 치우세요 (A=1, J=11, Q=12, K=13). K는 혼자 치울 수 있어요. 아래 두 장에 가려지지 않은 카드만 고를 수 있어요."
    GameType.TRIPEAKS -> "버림 더미 맨 위 카드보다 1 크거나 작은 카드를 눌러 옮기세요. 연속으로 옮길수록 콤보! 막히면 덱에서 새 카드를 넘기세요."
    GameType.SUDOKU -> "각 가로줄, 세로줄, 3×3 칸에 1~9가 한 번씩만 들어가도록 채우세요."
    GameType.SOKOBAN -> "화면을 밀거나 방향 버튼으로 일꾼을 움직여 모든 상자를 목표(●) 위로 옮기세요. 상자는 밀 수만 있고 당길 수 없어요."
    GameType.RIVER, GameType.BALANCE -> ""
    else -> LocalPuzzles.rules(game)
}

@Composable
private fun ServerPuzzleScreen(
    game: GameType,
    level: Level,
    prefs: Prefs,
    saves: SavedGames,
    resume: SavedGame?,
    onBack: () -> Unit,
    onSettings: () -> Unit,
    onWin: () -> Unit,
) {
    var reload by remember { mutableIntStateOf(0) }
    var result by remember { mutableStateOf<Result<JSONObject>?>(null) }
    // progress to hand to the screen: only for the continued puzzle, never after "새 문제"
    var restoreState by remember { mutableStateOf(resume?.state) }
    // once the puzzle is cleared nothing more is saved (a game that goes on after its target, like 블록, ends here too)
    var won by remember { mutableStateOf(false) }

    LaunchedEffect(reload) {
        won = false
        if (reload == 0 && resume != null) {
            result = Result.success(resume.puzzle)
            return@LaunchedEffect
        }
        restoreState = null
        result = null
        val r = runCatching {
            if (game.local) LocalPuzzles.generate(game, level) else Api.fetchPuzzle(prefs.serverUrl, game, level)
        }
        // a new puzzle replaces the earlier unfinished one right away
        r.onSuccess { saves.save(game, level, it, null) }
        result = r
    }

    val r = result
    when {
        r == null -> GameScaffold(title = game.title, subtitle = level.label, onBack = onBack) { pad ->
            Box(Modifier.padding(pad)) {
                LoadingView(if (game.local) "${level.label} 문제를 만드는 중…" else "서버에서 ${level.label} 문제를 받아오는 중…")
            }
        }
        r.isFailure -> GameScaffold(title = game.title, subtitle = level.label, onBack = onBack) { pad ->
            Box(Modifier.padding(pad)) {
                ErrorView(
                    message = r.exceptionOrNull()?.message ?: "알 수 없는 오류",
                    serverUrl = prefs.serverUrl,
                    onRetry = { reload++ },
                    onSettings = onSettings,
                )
            }
        }
        else -> key(reload) {
            val data = r.getOrThrow()
            val cb = GameCallbacks(
                onBack = onBack,
                onNewGame = { reload++ },
                onWin = {
                    won = true
                    saves.clear(game)
                    onWin()
                },
                saved = restoreState,
                onSave = { state -> if (!won) saves.save(game, level, data, state) },
            )
            when (game) {
                GameType.KLONDIKE -> KlondikeScreen(data, level, cb)
                GameType.SPIDER -> SpiderScreen(data, level, cb)
                GameType.FREECELL -> FreeCellScreen(data, level, cb)
                GameType.PYRAMID -> PyramidScreen(data, level, cb)
                GameType.TRIPEAKS -> TriPeaksScreen(data, level, cb)
                GameType.SUDOKU -> SudokuScreen(data, level, cb)
                GameType.SOKOBAN -> SokobanScreen(data, level, cb)
                GameType.PARKING -> ParkingScreen(data, level, cb)
                GameType.TANGRAM -> TangramScreen(data, level, cb)
                GameType.POLY -> PolyScreen(data, level, cb)
                GameType.ARROW -> ArrowScreen(data, level, cb)
                GameType.ONELINE -> OneLineScreen(data, level, cb)
                GameType.BLOCKS -> BlocksScreen(data, level, cb)
                GameType.RIVER, GameType.BALANCE -> Unit
            }
        }
    }
}

/** Begent account: log in to keep clear records on the server and in sync with the web and other devices. */
@Composable
private fun AccountDialog(prefs: Prefs, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val name = Account.userName
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (name == null) "Begent 계정" else "$name 님") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (name == null) {
                    Text("로그인하면 클리어 기록이 서버에 저장되고 웹·다른 기기와 동기화돼요.", fontSize = 14.sp, lineHeight = 20.sp)
                    val pending = prefs.pendingWins().values.sum()
                    if (pending > 0) Text("아직 올리지 않은 클리어 기록 ${pending}개는 로그인하면 계정에 더해져요.", fontSize = 12.sp, color = Color.Gray)
                    TextButton(onClick = {
                        SsoLogin.start(context)
                        onClose()
                    }) { Text("Begent 계정으로 로그인", fontWeight = FontWeight.Bold) }
                } else {
                    Text(
                        if (Account.syncing) "동기화 중…" else Account.lastSync ?: "아직 동기화하지 않았어요",
                        fontSize = 13.sp,
                        color = Color.Gray,
                    )
                    TextButton(enabled = !Account.syncing, onClick = { scope.launch { Account.sync(prefs) } }) { Text("지금 동기화") }
                    TextButton(onClick = { SsoLogin.openTab(context, Uri.parse(SsoLogin.ACCOUNT_URL)) }) { Text("Begent 계정 관리") }
                    TextButton(onClick = {
                        Account.logout(prefs)
                        onClose()
                    }) { Text("로그아웃", color = PuzzleColors.CardRed) }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("닫기") } },
    )
}

@Composable
private fun SettingsDialog(prefs: Prefs, onClose: () -> Unit) {
    var url by remember { mutableStateOf(prefs.serverUrl) }
    var status by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("퍼즐 서버 설정") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = url,
                    onValueChange = { url = it },
                    label = { Text("서버 주소") },
                    singleLine = true,
                )
                Text(
                    "기본: https://game.begentgroup.com\n로컬 테스트: http://10.0.2.2:8080 (에뮬레이터)",
                    fontSize = 12.sp,
                    color = Color.Gray,
                )
                status?.let { Text(it, fontSize = 13.sp) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                prefs.serverUrl = url
                onClose()
            }) { Text("저장") }
        },
        dismissButton = {
            TextButton(onClick = {
                status = "연결 확인 중…"
                scope.launch {
                    status = runCatching { Api.health(url) }.fold(
                        onSuccess = { "✅ 연결 성공 (${it.optJSONArray("games")?.length() ?: 0}개 게임 제공)" },
                        onFailure = { "❌ 연결 실패: ${it.message}" },
                    )
                }
            }) { Text("연결 테스트") }
        },
    )
}
