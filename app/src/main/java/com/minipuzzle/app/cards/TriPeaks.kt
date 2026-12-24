package com.minipuzzle.app.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.AutoSave
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import org.json.JSONObject

data class TriPeaksState(
    val tableau: List<Card?>, // 28 slots, null = played
    val stock: List<Card>, // top = last
    val waste: List<Card>, // top = last
    val wrap: Boolean,
    val streak: Int = 0,
    val bestStreak: Int = 0,
    val moves: Int = 0,
) {
    val won get() = tableau.all { it == null }
}

object TriPeaksRules {
    /** Which two cards cover each slot (rows: 0-2, 3-8, 9-17, 18-27). */
    val COVER: List<List<Int>> = buildList {
        for (p in 0 until 3) add(listOf(3 + 2 * p, 4 + 2 * p))
        for (j in 0 until 6) {
            val p = j / 2
            add(listOf(9 + j + p, 10 + j + p))
        }
        for (k in 0 until 9) add(listOf(18 + k, 19 + k))
        repeat(10) { add(emptyList()) }
    }

    /** Position of each slot in units of card width (x) and row (y). */
    fun position(i: Int): Pair<Float, Int> = when {
        i < 3 -> (3 * i + 1.5f) to 0
        i < 9 -> {
            val j = i - 3
            (j + j / 2 + 1f) to 1
        }
        i < 18 -> ((i - 9) + 0.5f) to 2
        else -> (i - 18).toFloat() to 3
    }

    fun fromJson(o: JSONObject): TriPeaksState {
        val stock = o.getJSONArray("stock").toCards()
        return TriPeaksState(
            tableau = o.getJSONArray("tableau").toCards(),
            stock = stock.dropLast(1),
            waste = listOf(stock.last()),
            wrap = o.optBoolean("wrap", false),
        )
    }

    fun isOpen(s: TriPeaksState, i: Int) = s.tableau[i] != null && COVER[i].all { s.tableau[it] == null }

    fun fits(s: TriPeaksState, card: Card): Boolean {
        val top = s.waste.lastOrNull() ?: return false
        val d = kotlin.math.abs(card.rank - top.rank)
        return d == 1 || (s.wrap && d == 12)
    }

    fun play(s: TriPeaksState, i: Int): TriPeaksState? {
        val card = s.tableau[i] ?: return null
        if (!isOpen(s, i) || !fits(s, card)) return null
        val streak = s.streak + 1
        return s.copy(
            tableau = s.tableau.toMutableList().also { it[i] = null },
            waste = s.waste + card,
            streak = streak,
            bestStreak = maxOf(s.bestStreak, streak),
            moves = s.moves + 1,
        )
    }

    fun draw(s: TriPeaksState): TriPeaksState? {
        if (s.stock.isEmpty()) return null
        return s.copy(stock = s.stock.dropLast(1), waste = s.waste + s.stock.last(), streak = 0, moves = s.moves + 1)
    }

    fun playable(s: TriPeaksState) = (0 until 28).filter { isOpen(s, it) && fits(s, s.tableau[it]!!) }

    fun stuck(s: TriPeaksState) = !s.won && s.stock.isEmpty() && playable(s).isEmpty()
}

@Composable
fun TriPeaksScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val history = remember { History(cb.restore { TriPeaksSave.decode(it) } ?: TriPeaksRules.fromJson(data)) }
    AutoSave(cb.onSave, history.state) { TriPeaksSave.encode(it) }
    val s = history.state
    var hint by remember { mutableStateOf<Int?>(null) }
    var stockHint by remember { mutableStateOf(false) }
    var reported by remember { mutableStateOf(false) }

    if (s.won && !reported) {
        reported = true
        cb.onWin()
    }

    fun commit(next: TriPeaksState?) {
        if (next != null) {
            history.push(next)
            hint = null
            stockHint = false
        }
    }

    GameScaffold(
        title = "트라이픽스",
        subtitle = "${level.label} · ${if (s.wrap) "K↔A 연결" else "K↔A 연결 없음"} · 콤보 ${s.streak} (최고 ${s.bestStreak})",
        onBack = cb.onBack,
        background = PuzzleColors.Felt,
        bottomBarColor = PuzzleColors.FeltDark,
        bottomBar = {
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo) {
                    // Undo restores the board, but the best combo achieved is kept as a record.
                    val best = history.state.bestStreak
                    history.undo()
                    val prev = history.state
                    if (prev.bestStreak < best) history.replace(prev.copy(bestStreak = best))
                    hint = null
                    stockHint = false
                }
                SmallAction("힌트") {
                    hint = TriPeaksRules.playable(s).firstOrNull()
                    stockHint = hint == null && s.stock.isNotEmpty()
                }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        },
    ) { pad ->
        BoxWithConstraints(Modifier.fillMaxSize().padding(pad).padding(6.dp)) {
            val cw = minOf(maxWidth / 10.2f, (maxHeight - 60.dp) / (CARD_RATIO * 4.2f))
            val ch = cw * CARD_RATIO
            val stepX = cw * 1.02f
            val stepY = ch * 0.5f
            Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                Spacer(Modifier.height(12.dp))
                Box(Modifier.width(stepX * 9 + cw).height(stepY * 3 + ch)) {
                    for (i in 0 until 28) {
                        val card = s.tableau[i] ?: continue
                        val (x, row) = TriPeaksRules.position(i)
                        val open = TriPeaksRules.isOpen(s, i)
                        CardView(
                            card = card,
                            faceUp = open,
                            width = cw,
                            modifier = Modifier.offset(x = stepX * x, y = stepY * row),
                            hint = hint == i,
                            onClick = { commit(TriPeaksRules.play(s, i)) },
                        )
                    }
                }
                Spacer(Modifier.height(28.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        // stock as a small fanned stack
                        Box(Modifier.width(cw * 1.4f + cw * 0.06f * minOf(s.stock.size, 12)).height(ch * 1.4f)) {
                            if (s.stock.isEmpty()) CardView(null, false, cw * 1.4f, placeholder = "✕")
                            for (k in 0 until minOf(s.stock.size, 12)) {
                                CardView(
                                    card = s.stock[k],
                                    faceUp = false,
                                    width = cw * 1.4f,
                                    hint = stockHint && k == minOf(s.stock.size, 12) - 1,
                                    modifier = Modifier.offset(x = cw * 0.06f * k),
                                    onClick = { commit(TriPeaksRules.draw(s)) },
                                )
                            }
                        }
                        Text("덱 ${s.stock.size}", color = Color.White, fontSize = 12.sp)
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CardView(card = s.waste.lastOrNull(), faceUp = true, width = cw * 1.4f)
                        Text("버림", color = Color.White, fontSize = 12.sp)
                    }
                }
                Spacer(Modifier.height(16.dp))
                if (s.streak >= 3) {
                    Text("🔥 ${s.streak} 콤보!", color = PuzzleColors.Gold, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                }
                if (TriPeaksRules.stuck(s)) {
                    Text(
                        "덱이 비었고 더 이상 놓을 카드가 없어요.\n되돌리기로 다른 길을 찾아보세요.",
                        color = Color.White,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }

    if (s.won) {
        ResultDialog(
            title = "🎉 클리어!",
            message = "세 봉우리를 모두 정복했어요!\n최고 콤보 ${s.bestStreak} · 남은 덱 ${s.stock.size}장",
            confirmText = "새 게임",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}
