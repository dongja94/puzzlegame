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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.AutoSave
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.DragDropState
import com.minipuzzle.app.ui.DragHost
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import kotlinx.coroutines.delay
import org.json.JSONObject

data class SpiderState(
    val tableau: List<List<PCard>>,
    val stock: List<Card>,
    val completed: List<Suit> = emptyList(),
    val moves: Int = 0,
) {
    val won get() = completed.size == 8
}

object SpiderRules {
    fun fromJson(o: JSONObject) = SpiderState(
        tableau = o.getJSONArray("tableau").toCardColumns().map { col -> col.mapIndexed { i, c -> PCard(c, i == col.lastIndex) } },
        stock = o.getJSONArray("stock").toCards(),
    )

    /** A run can be picked up when it is face up, same suit and descending. */
    fun isRun(col: List<PCard>, from: Int): Boolean {
        if (from !in col.indices || !col[from].up) return false
        for (i in from until col.lastIndex) {
            val a = col[i].card
            val b = col[i + 1].card
            if (!col[i + 1].up || a.suit != b.suit || a.rank != b.rank + 1) return false
        }
        return true
    }

    private fun normalize(t: List<List<PCard>>, completed: List<Suit>): Pair<List<List<PCard>>, List<Suit>> {
        val done = completed.toMutableList()
        val cols = t.map { col ->
            var c = col
            if (c.size >= 13) {
                val tail = c.takeLast(13)
                val suit = tail[0].card.suit
                if (tail.all { it.up && it.card.suit == suit } && tail.mapIndexed { i, p -> p.card.rank == 13 - i }.all { it }) {
                    c = c.dropLast(13)
                    done += suit
                }
            }
            if (c.isNotEmpty() && !c.last().up) c = c.dropLast(1) + c.last().copy(up = true)
            c
        }
        return cols to done
    }

    fun move(s: SpiderState, from: Int, index: Int, to: Int): SpiderState? {
        if (from == to || !isRun(s.tableau[from], index)) return null
        val run = s.tableau[from].drop(index)
        val target = s.tableau[to]
        if (target.isNotEmpty() && target.last().card.rank != run[0].card.rank + 1) return null
        val t = s.tableau.mapIndexed { i, c ->
            when (i) {
                from -> c.take(index)
                to -> c + run
                else -> c
            }
        }
        val (cols, done) = normalize(t, s.completed)
        return s.copy(tableau = cols, completed = done, moves = s.moves + 1)
    }

    fun autoMove(s: SpiderState, from: Int, index: Int): SpiderState? {
        if (!isRun(s.tableau[from], index)) return null
        val card = s.tableau[from][index].card
        val targets = (0 until 10).filter { it != from }
        val sameSuit = targets.filter { s.tableau[it].lastOrNull()?.card?.let { t -> t.rank == card.rank + 1 && t.suit == card.suit } == true }
        val anySuit = targets.filter { s.tableau[it].lastOrNull()?.card?.rank == card.rank + 1 }
        val empty = if (index > 0) targets.filter { s.tableau[it].isEmpty() } else emptyList()
        for (t in sameSuit + anySuit + empty) move(s, from, index, t)?.let { return it }
        return null
    }

    fun canDeal(s: SpiderState) = s.stock.isNotEmpty() && s.tableau.none { it.isEmpty() }

    fun deal(s: SpiderState): SpiderState? {
        if (!canDeal(s)) return null
        val n = minOf(10, s.stock.size)
        val drawn = s.stock.takeLast(n).reversed()
        val t = s.tableau.mapIndexed { i, c -> if (i < n) c + PCard(drawn[i], true) else c }
        val (cols, done) = normalize(t, s.completed)
        return s.copy(tableau = cols, stock = s.stock.dropLast(n), completed = done, moves = s.moves + 1)
    }

    /** Finds any useful move for the hint button: (from, index, to). */
    fun hint(s: SpiderState): Triple<Int, Int, Int>? {
        var best: Triple<Int, Int, Int>? = null
        var bestScore = -1
        for (f in 0 until 10) {
            val col = s.tableau[f]
            for (i in col.indices) {
                if (!isRun(col, i)) continue
                val card = col[i].card
                for (t in 0 until 10) {
                    if (t == f) continue
                    val top = s.tableau[t].lastOrNull() ?: continue
                    if (top.card.rank != card.rank + 1) continue
                    // skip moves that just shuffle between equally good spots
                    val below = col.getOrNull(i - 1)
                    val alreadyPlaced = below != null && below.up && below.card.rank == card.rank + 1 && below.card.suit == card.suit
                    if (alreadyPlaced) continue
                    val score = (if (top.card.suit == card.suit) 2 else 0) + (if (below != null && !below.up) 3 else 0) + (if (i == 0) 1 else 0)
                    if (score > bestScore) {
                        bestScore = score
                        best = Triple(f, i, t)
                    }
                }
                break // only the longest run start in each column matters
            }
        }
        return best
    }
}

@Composable
fun SpiderScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val history = remember { History(cb.restore { SpiderSave.decode(it) } ?: SpiderRules.fromJson(data)) }
    AutoSave(cb.onSave, history.state) { SpiderSave.encode(it) }
    val s = history.state
    var sel by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    var hint by remember { mutableStateOf<Triple<Int, Int, Int>?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var reported by remember { mutableStateOf(false) }
    val suits = data.optInt("suits", 1)

    LaunchedEffect(hint) {
        if (hint != null) {
            delay(1500)
            hint = null
        }
    }
    LaunchedEffect(message) {
        if (message != null) {
            delay(2000)
            message = null
        }
    }
    if (s.won && !reported) {
        reported = true
        cb.onWin()
    }

    fun commit(next: SpiderState?): Boolean {
        if (next == null) return false
        history.push(next)
        sel = null
        hint = null
        return true
    }

    fun tapCard(col: Int, idx: Int) {
        val cur = sel
        if (cur == null) {
            if (SpiderRules.isRun(s.tableau[col], idx)) sel = col to idx
            return
        }
        if (cur.first == col) {
            if (cur.second == idx) {
                if (!commit(SpiderRules.autoMove(s, col, idx))) sel = null
            } else {
                sel = if (SpiderRules.isRun(s.tableau[col], idx)) col to idx else null
            }
            return
        }
        if (!commit(SpiderRules.move(s, cur.first, cur.second, col))) {
            sel = if (SpiderRules.isRun(s.tableau[col], idx)) col to idx else null
        }
    }

    val drag = remember { DragDropState() }
    drag.onStart = { sel = null; hint = null }
    drag.accept = { src, t ->
        val (from, idx) = src as Pair<*, *>
        SpiderRules.move(s, from as Int, idx as Int, (t as Zone.Tab).i) != null
    }
    drag.onDrop = { src, t ->
        val (from, idx) = src as Pair<*, *>
        commit(SpiderRules.move(s, from as Int, idx as Int, (t as Zone.Tab).i))
    }

    GameScaffold(
        title = "스파이더",
        subtitle = "${level.label} · ${suits}무늬 · 완성 ${s.completed.size}/8 · 이동 ${s.moves}",
        onBack = cb.onBack,
        background = PuzzleColors.Felt,
        bottomBarColor = PuzzleColors.FeltDark,
        bottomBar = {
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo(); sel = null }
                SmallAction("힌트") {
                    hint = SpiderRules.hint(s)
                    if (hint == null) message = if (s.stock.isNotEmpty()) "덱에서 카드를 나눠 보세요" else "더 이상 움직일 수 있는 카드가 없어요"
                }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        },
    ) { pad ->
        DragHost(drag, Modifier.fillMaxSize().padding(pad)) {
        BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal = 3.dp, vertical = 6.dp)) {
            val gap = 3.dp
            val cw = (maxWidth - gap * 9) / 10
            val ch = cw * CARD_RATIO
            Column {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    // completed suits
                    Box(Modifier.weight(1f).height(ch)) {
                        s.completed.forEachIndexed { i, suit ->
                            CardView(Card(suit, 13), true, cw, modifier = Modifier.offset(x = cw * 0.35f * i))
                        }
                    }
                    message?.let {
                        Text(it, color = Color.White, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp))
                    }
                    // stock: one back per remaining deal
                    val deals = s.stock.size / 10
                    Box(
                        Modifier.size(cw + cw * 0.25f * (maxOf(deals, 1) - 1), ch),
                    ) {
                        if (deals == 0) CardView(null, false, cw)
                        for (d in 0 until deals) {
                            CardView(
                                card = s.stock[0],
                                faceUp = false,
                                width = cw,
                                modifier = Modifier.offset(x = cw * 0.25f * d),
                                onClick = {
                                    if (!commit(SpiderRules.deal(s))) {
                                        message = "빈 줄이 있으면 카드를 나눌 수 없어요"
                                    }
                                },
                            )
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    val pileHeight = this@BoxWithConstraints.maxHeight - ch - 10.dp
                    for (c in 0 until 10) {
                        val h = hint
                        FannedPile(
                            cards = s.tableau[c],
                            width = cw,
                            maxHeight = pileHeight,
                            selectedFrom = sel?.takeIf { it.first == c }?.second,
                            hintFrom = h?.takeIf { it.first == c }?.second,
                            highlightPile = h?.third == c,
                            drag = drag,
                            dragKey = { i -> if (SpiderRules.isRun(s.tableau[c], i)) c to i else null },
                            dropKey = Zone.Tab(c),
                            onCardClick = { i -> tapCard(c, i) },
                            onPileClick = {
                                val cur = sel
                                if (cur != null && s.tableau[c].isEmpty()) {
                                    if (!commit(SpiderRules.move(s, cur.first, cur.second, c))) sel = null
                                }
                            },
                        )
                    }
                }
            }
        }
        }
    }

    if (s.won) {
        ResultDialog(
            title = "🎉 클리어!",
            message = "${s.moves}번 이동으로 8묶음을 모두 완성했어요.",
            confirmText = "새 게임",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}
