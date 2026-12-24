package com.minipuzzle.app.cards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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

data class FreeCellState(
    val tableau: List<List<Card>>,
    val cells: List<Card?>,
    val foundations: List<Int>, // top rank per suit
    val moves: Int = 0,
) {
    val won get() = foundations.all { it == 13 }
}

sealed interface FSel {
    data class Tab(val col: Int, val index: Int) : FSel
    data class Cell(val i: Int) : FSel
}

object FreeCellRules {
    fun fromJson(o: JSONObject) = FreeCellState(
        tableau = o.getJSONArray("tableau").toCardColumns(),
        cells = List(o.optInt("freeCells", 4)) { null },
        foundations = List(4) { 0 },
    )

    fun isRun(col: List<Card>, from: Int): Boolean {
        if (from !in col.indices) return false
        for (i in from until col.lastIndex) {
            if (col[i].red == col[i + 1].red || col[i].rank != col[i + 1].rank + 1) return false
        }
        return true
    }

    fun maxMovable(s: FreeCellState, toEmpty: Boolean): Int {
        val freeCells = s.cells.count { it == null }
        var emptyCols = s.tableau.count { it.isEmpty() }
        if (toEmpty) emptyCols--
        return (freeCells + 1) shl maxOf(emptyCols, 0)
    }

    fun picked(s: FreeCellState, sel: FSel): List<Card>? = when (sel) {
        is FSel.Tab -> if (isRun(s.tableau[sel.col], sel.index)) s.tableau[sel.col].drop(sel.index) else null
        is FSel.Cell -> s.cells[sel.i]?.let { listOf(it) }
    }

    private fun remove(s: FreeCellState, sel: FSel) = when (sel) {
        is FSel.Tab -> s.copy(tableau = s.tableau.mapIndexed { i, c -> if (i == sel.col) c.take(sel.index) else c })
        is FSel.Cell -> s.copy(cells = s.cells.mapIndexed { i, c -> if (i == sel.i) null else c })
    }

    fun toTableau(s: FreeCellState, sel: FSel, col: Int): FreeCellState? {
        if (sel is FSel.Tab && sel.col == col) return null
        val cards = picked(s, sel) ?: return null
        val target = s.tableau[col]
        if (cards.size > maxMovable(s, target.isEmpty())) return null
        if (target.isNotEmpty()) {
            val top = target.last()
            if (top.red == cards[0].red || top.rank != cards[0].rank + 1) return null
        }
        val r = remove(s, sel)
        return autoplay(r.copy(tableau = r.tableau.mapIndexed { i, c -> if (i == col) c + cards else c }, moves = s.moves + 1))
    }

    fun toCell(s: FreeCellState, sel: FSel, cell: Int? = null): FreeCellState? {
        val cards = picked(s, sel) ?: return null
        if (cards.size != 1 || sel is FSel.Cell) return null
        val idx = cell ?: s.cells.indexOfFirst { it == null }
        if (idx < 0 || s.cells[idx] != null) return null
        val r = remove(s, sel)
        return autoplay(r.copy(cells = r.cells.mapIndexed { i, c -> if (i == idx) cards[0] else c }, moves = s.moves + 1))
    }

    fun toFoundation(s: FreeCellState, sel: FSel): FreeCellState? {
        val cards = picked(s, sel) ?: return null
        if (cards.size != 1) return null
        val c = cards[0]
        if (s.foundations[c.suit.ordinal] != c.rank - 1) return null
        val r = remove(s, sel)
        return autoplay(r.copy(foundations = r.foundations.mapIndexed { i, v -> if (i == c.suit.ordinal) c.rank else v }, moves = s.moves + 1))
    }

    fun autoMove(s: FreeCellState, sel: FSel): FreeCellState? {
        toFoundation(s, sel)?.let { return it }
        val nonEmpty = (0 until 8).filter { s.tableau[it].isNotEmpty() }
        val empty = (0 until 8).filter { s.tableau[it].isEmpty() }
        for (c in nonEmpty + empty) toTableau(s, sel, c)?.let { return it }
        return toCell(s, sel)
    }

    /** Moves cards to the foundation while it can never hurt (both opposite colours are high enough). */
    fun autoplay(s0: FreeCellState): FreeCellState {
        var s = s0
        fun safe(c: Card): Boolean {
            if (s.foundations[c.suit.ordinal] != c.rank - 1) return false
            if (c.rank <= 2) return true
            val opposite = Suit.entries.filter { it.red != c.red }
            return opposite.all { s.foundations[it.ordinal] >= c.rank - 1 }
        }
        var changed = true
        while (changed) {
            changed = false
            for (col in 0 until 8) {
                val c = s.tableau[col].lastOrNull() ?: continue
                if (safe(c)) {
                    s = s.copy(
                        tableau = s.tableau.mapIndexed { i, t -> if (i == col) t.dropLast(1) else t },
                        foundations = s.foundations.mapIndexed { i, v -> if (i == c.suit.ordinal) c.rank else v },
                    )
                    changed = true
                }
            }
            for (ci in s.cells.indices) {
                val c = s.cells[ci] ?: continue
                if (safe(c)) {
                    s = s.copy(
                        cells = s.cells.mapIndexed { i, x -> if (i == ci) null else x },
                        foundations = s.foundations.mapIndexed { i, v -> if (i == c.suit.ordinal) c.rank else v },
                    )
                    changed = true
                }
            }
        }
        return s
    }

    fun hasMoves(s: FreeCellState): Boolean {
        if (s.cells.any { it == null } && s.tableau.any { it.isNotEmpty() }) return true
        val sources = s.tableau.indices.filter { s.tableau[it].isNotEmpty() }.map { FSel.Tab(it, s.tableau[it].lastIndex) } +
            s.cells.indices.filter { s.cells[it] != null }.map { FSel.Cell(it) }
        return sources.any { sel -> toFoundation(s, sel) != null || (0 until 8).any { toTableau(s, sel, it) != null } }
    }
}

@Composable
fun FreeCellScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val history = remember { History(cb.restore { FreeCellSave.decode(it) } ?: FreeCellRules.autoplay(FreeCellRules.fromJson(data))) }
    AutoSave(cb.onSave, history.state) { FreeCellSave.encode(it) }
    val s = history.state
    var sel by remember { mutableStateOf<FSel?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var reported by remember { mutableStateOf(false) }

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

    fun commit(next: FreeCellState?): Boolean {
        if (next == null) return false
        history.push(next)
        sel = null
        return true
    }

    fun failMove(cur: FSel, target: Int?) {
        val n = FreeCellRules.picked(s, cur)?.size ?: 0
        if (target != null && n > FreeCellRules.maxMovable(s, s.tableau[target].isEmpty())) {
            message = "지금은 최대 ${FreeCellRules.maxMovable(s, s.tableau[target].isEmpty())}장까지 옮길 수 있어요"
        }
    }

    fun tapTab(col: Int, idx: Int) {
        val target = FSel.Tab(col, idx)
        val cur = sel
        if (cur == null) {
            if (FreeCellRules.picked(s, target) != null) sel = target
            return
        }
        if (cur == target) {
            if (!commit(FreeCellRules.autoMove(s, cur))) sel = null
            return
        }
        if (!commit(FreeCellRules.toTableau(s, cur, col))) {
            failMove(cur, col)
            sel = if (FreeCellRules.picked(s, target) != null) target else null
        }
    }

    fun tapCell(i: Int) {
        val cur = sel
        if (cur == null) {
            if (s.cells[i] != null) sel = FSel.Cell(i)
            return
        }
        if (cur == FSel.Cell(i)) {
            if (!commit(FreeCellRules.autoMove(s, cur))) sel = null
            return
        }
        if (!commit(FreeCellRules.toCell(s, cur, i))) sel = if (s.cells[i] != null) FSel.Cell(i) else null
    }

    val stuck = !s.won && !FreeCellRules.hasMoves(s)

    fun dropResult(src: FSel, zone: Zone): FreeCellState? = when (zone) {
        is Zone.Tab -> FreeCellRules.toTableau(s, src, zone.i)
        is Zone.Cell -> FreeCellRules.toCell(s, src, zone.i)
        is Zone.Found -> {
            val one = FreeCellRules.picked(s, src)?.singleOrNull()
            if (one != null && one.suit.ordinal == zone.i) FreeCellRules.toFoundation(s, src) else null
        }
    }

    val drag = remember { DragDropState() }
    drag.onStart = { sel = null }
    drag.accept = { src, t -> dropResult(src as FSel, t as Zone) != null }
    drag.onDrop = { src, t -> commit(dropResult(src as FSel, t as Zone)) }
    drag.onReject = { src, t -> if (t is Zone.Tab) failMove(src as FSel, t.i) }

    GameScaffold(
        title = "프리셀",
        subtitle = "${level.label} · 프리셀 ${s.cells.size}칸 · 이동 ${s.moves}",
        onBack = cb.onBack,
        background = PuzzleColors.Felt,
        bottomBarColor = PuzzleColors.FeltDark,
        bottomBar = {
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo(); sel = null }
                SmallAction("처음부터", enabled = history.canUndo) {
                    history.reset(FreeCellRules.autoplay(FreeCellRules.fromJson(data)))
                    sel = null
                }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        },
    ) { pad ->
        DragHost(drag, Modifier.fillMaxSize().padding(pad)) {
        BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal = 4.dp, vertical = 8.dp)) {
            val gap = 4.dp
            val cw = (maxWidth - gap * 7) / 8
            val ch = cw * CARD_RATIO
            Column {
                Row(horizontalArrangement = Arrangement.spacedBy(gap), verticalAlignment = Alignment.CenterVertically) {
                    for (i in 0 until 4) {
                        if (i < s.cells.size) {
                            CardSlot(
                                top = s.cells[i],
                                under = null,
                                width = cw,
                                drag = drag,
                                dragKey = if (s.cells[i] != null) FSel.Cell(i) else null,
                                dropKey = Zone.Cell(i),
                                placeholder = "",
                                selected = sel == FSel.Cell(i),
                                onClick = { tapCell(i) },
                            )
                        } else {
                            Spacer(Modifier.width(cw))
                        }
                    }
                    for (suit in 0 until 4) {
                        val r = s.foundations[suit]
                        CardSlot(
                            top = if (r > 0) Card(Suit.entries[suit], r) else null,
                            under = if (r > 1) Card(Suit.entries[suit], r - 1) else null,
                            width = cw,
                            drag = drag,
                            dragKey = null,
                            dropKey = Zone.Found(suit),
                            placeholder = Suit.entries[suit].symbol,
                            onClick = {
                                val cur = sel
                                if (cur != null && !commit(FreeCellRules.toFoundation(s, cur))) sel = null
                            },
                        )
                    }
                }
                Row(Modifier.fillMaxWidth().height(22.dp), verticalAlignment = Alignment.CenterVertically) {
                    val text = message ?: if (stuck) "더 이상 이동할 수 없어요. 되돌리기를 해 보세요." else ""
                    Text(text, color = Color.White, fontSize = 12.sp)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    val pileHeight = this@BoxWithConstraints.maxHeight - ch - 22.dp
                    for (c in 0 until 8) {
                        FannedPile(
                            cards = s.tableau[c].map { PCard(it, true) },
                            width = cw,
                            maxHeight = pileHeight,
                            selectedFrom = (sel as? FSel.Tab)?.takeIf { it.col == c }?.index,
                            drag = drag,
                            dragKey = { i -> if (FreeCellRules.isRun(s.tableau[c], i)) FSel.Tab(c, i) else null },
                            dropKey = Zone.Tab(c),
                            onCardClick = { i -> tapTab(c, i) },
                            onPileClick = {
                                val cur = sel
                                if (cur != null && s.tableau[c].isEmpty()) {
                                    if (!commit(FreeCellRules.toTableau(s, cur, c))) {
                                        failMove(cur, c)
                                        sel = null
                                    }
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
            message = "${s.moves}번 이동으로 모든 카드를 정리했어요.",
            confirmText = "새 게임",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}
