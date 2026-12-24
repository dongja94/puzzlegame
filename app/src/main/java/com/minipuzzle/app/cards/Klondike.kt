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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.AutoSave
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.DragDropState
import com.minipuzzle.app.ui.DragHost
import com.minipuzzle.app.ui.dragSource
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import kotlinx.coroutines.delay
import org.json.JSONObject

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------
data class KlondikeState(
    val tableau: List<List<PCard>>,
    val stock: List<Card>, // top = last
    val waste: List<Card>, // top = last
    val foundations: List<Int>, // top rank per suit (index = Suit.ordinal)
    val drawCount: Int,
    val maxPasses: Int, // 0 = unlimited
    val pass: Int = 0,
    val moves: Int = 0,
) {
    val won get() = foundations.all { it == 13 }
    val canAutoComplete get() = !won && stock.isEmpty() && waste.isEmpty() && tableau.all { col -> col.all { it.up } }
}

sealed interface KSel {
    data class Tab(val col: Int, val index: Int) : KSel
    data object Waste : KSel
    data class Found(val suit: Int) : KSel
}

object KlondikeRules {
    fun fromJson(o: JSONObject): KlondikeState {
        val tab = o.getJSONArray("tableau").toCardColumns().map { col ->
            col.mapIndexed { i, c -> PCard(c, i == col.lastIndex) }
        }
        return KlondikeState(
            tableau = tab,
            stock = o.getJSONArray("stock").toCards(),
            waste = emptyList(),
            foundations = List(4) { 0 },
            drawCount = o.optInt("drawCount", 1),
            maxPasses = o.optInt("maxPasses", 0),
        )
    }

    fun canStack(card: Card, col: List<PCard>): Boolean {
        if (col.isEmpty()) return card.rank == 13
        val top = col.last()
        return top.up && top.card.red != card.red && top.card.rank == card.rank + 1
    }

    private fun flipTops(t: List<List<PCard>>) = t.map { col ->
        if (col.isNotEmpty() && !col.last().up) col.dropLast(1) + col.last().copy(up = true) else col
    }

    fun draw(s: KlondikeState): KlondikeState? {
        if (s.stock.isNotEmpty()) {
            val n = minOf(s.drawCount, s.stock.size)
            val drawn = s.stock.takeLast(n).reversed()
            return s.copy(stock = s.stock.dropLast(n), waste = s.waste + drawn, moves = s.moves + 1)
        }
        if (s.waste.isEmpty()) return null
        if (s.maxPasses != 0 && s.pass + 1 >= s.maxPasses) return null
        return s.copy(stock = s.waste.reversed(), waste = emptyList(), pass = s.pass + 1, moves = s.moves + 1)
    }

    /** Cards that the selection represents (bottom → top). */
    fun picked(s: KlondikeState, sel: KSel): List<Card>? = when (sel) {
        is KSel.Tab -> s.tableau[sel.col].drop(sel.index).takeIf { run -> run.isNotEmpty() && run.all { it.up } }?.map { it.card }
        KSel.Waste -> s.waste.lastOrNull()?.let { listOf(it) }
        is KSel.Found -> s.foundations[sel.suit].takeIf { it > 0 }?.let { listOf(Card(Suit.entries[sel.suit], it)) }
    }

    private fun removeFrom(s: KlondikeState, sel: KSel): KlondikeState = when (sel) {
        is KSel.Tab -> s.copy(tableau = s.tableau.mapIndexed { i, c -> if (i == sel.col) c.take(sel.index) else c })
        KSel.Waste -> s.copy(waste = s.waste.dropLast(1))
        is KSel.Found -> s.copy(foundations = s.foundations.mapIndexed { i, r -> if (i == sel.suit) r - 1 else r })
    }

    fun toTableau(s: KlondikeState, sel: KSel, col: Int): KlondikeState? {
        if (sel is KSel.Tab && sel.col == col) return null
        val cards = picked(s, sel) ?: return null
        if (!canStack(cards.first(), s.tableau[col])) return null
        val removed = removeFrom(s, sel)
        val t = removed.tableau.mapIndexed { i, c -> if (i == col) c + cards.map { PCard(it, true) } else c }
        return removed.copy(tableau = flipTops(t), moves = s.moves + 1)
    }

    fun toFoundation(s: KlondikeState, sel: KSel): KlondikeState? {
        if (sel is KSel.Found) return null
        val cards = picked(s, sel) ?: return null
        if (cards.size != 1) return null
        val c = cards[0]
        if (s.foundations[c.suit.ordinal] != c.rank - 1) return null
        val removed = removeFrom(s, sel)
        return removed.copy(
            tableau = flipTops(removed.tableau),
            foundations = removed.foundations.mapIndexed { i, r -> if (i == c.suit.ordinal) c.rank else r },
            moves = s.moves + 1,
        )
    }

    fun autoMove(s: KlondikeState, sel: KSel): KlondikeState? {
        toFoundation(s, sel)?.let { return it }
        val order = (0 until 7).sortedBy { if (s.tableau[it].isEmpty()) 1 else 0 }
        for (c in order) toTableau(s, sel, c)?.let { return it }
        return null
    }

    /** One step of auto-complete: lowest available card to its foundation. */
    fun autoStep(s: KlondikeState): KlondikeState? {
        val best = s.tableau.indices.filter { s.tableau[it].isNotEmpty() }
            .minByOrNull { s.tableau[it].last().card.rank } ?: return null
        return toFoundation(s, KSel.Tab(best, s.tableau[best].lastIndex))
    }
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
@Composable
fun KlondikeScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val history = remember { History(cb.restore { KlondikeSave.decode(it) } ?: KlondikeRules.fromJson(data)) }
    AutoSave(cb.onSave, history.state) { KlondikeSave.encode(it) }
    val s = history.state
    var sel by remember { mutableStateOf<KSel?>(null) }
    var autoRunning by remember { mutableStateOf(false) }
    var reported by remember { mutableStateOf(false) }

    fun commit(next: KlondikeState?): Boolean {
        if (next == null) return false
        history.push(next)
        sel = null
        return true
    }

    fun tapTarget(target: KSel) {
        val cur = sel
        if (cur == null) {
            if (KlondikeRules.picked(s, target) != null) sel = target
            return
        }
        if (cur == target) {
            if (!commit(KlondikeRules.autoMove(s, cur))) sel = null
            return
        }
        val moved = when (target) {
            is KSel.Tab -> commit(KlondikeRules.toTableau(s, cur, target.col))
            is KSel.Found -> commit(KlondikeRules.toFoundation(s, cur))
            KSel.Waste -> false
        }
        if (!moved) sel = if (KlondikeRules.picked(s, target) != null) target else null
    }

    LaunchedEffect(autoRunning) {
        if (!autoRunning) return@LaunchedEffect
        var cur = history.state
        history.push(cur)
        while (true) {
            cur = KlondikeRules.autoStep(cur) ?: break
            history.replace(cur)
            delay(70)
        }
        autoRunning = false
    }

    if (s.won && !reported) {
        reported = true
        cb.onWin()
    }

    fun dropResult(src: KSel, zone: Zone): KlondikeState? = when (zone) {
        is Zone.Tab -> KlondikeRules.toTableau(s, src, zone.i)
        is Zone.Found -> {
            val one = KlondikeRules.picked(s, src)?.singleOrNull()
            if (one != null && one.suit.ordinal == zone.i) KlondikeRules.toFoundation(s, src) else null
        }
        is Zone.Cell -> null
    }

    val drag = remember { DragDropState() }
    drag.onStart = { sel = null }
    drag.accept = { src, t -> !autoRunning && dropResult(src as KSel, t as Zone) != null }
    drag.onDrop = { src, t -> commit(dropResult(src as KSel, t as Zone)) }

    val passText = if (s.maxPasses == 0) "" else " · 덱 ${s.pass + 1}/${s.maxPasses}회차"
    GameScaffold(
        title = "클론다이크",
        subtitle = "${level.label} · ${s.drawCount}장씩 넘기기 · 이동 ${s.moves}$passText",
        onBack = cb.onBack,
        background = PuzzleColors.Felt,
        bottomBarColor = PuzzleColors.FeltDark,
        bottomBar = {
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo && !autoRunning) { history.undo(); sel = null }
                if (s.canAutoComplete) SmallAction("자동 완성", primary = true, enabled = !autoRunning) { autoRunning = true }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        },
    ) { pad ->
        DragHost(drag, Modifier.fillMaxSize().padding(pad)) {
        BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal = 4.dp, vertical = 8.dp)) {
            val gap = 4.dp
            val cw = (maxWidth - gap * 6) / 7
            val ch = cw * CARD_RATIO
            Column {
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    // stock
                    CardView(
                        card = s.stock.lastOrNull(),
                        faceUp = false,
                        width = cw,
                        placeholder = if (KlondikeRules.draw(s) != null) "↻" else "✕",
                        onClick = { sel = null; commit(KlondikeRules.draw(s)) },
                    )
                    // waste (fanned when drawing three)
                    Box(Modifier.size(cw * 2 + gap, ch)) {
                        val fan = s.drawCount == 3
                        // draw-1 keeps the card below underneath, so it shows while the top is dragged
                        val shown = if (fan) s.waste.takeLast(3) else s.waste.takeLast(2)
                        if (shown.isEmpty()) CardView(null, false, cw)
                        shown.forEachIndexed { i, c ->
                            val isTop = i == shown.lastIndex
                            val key = if (isTop) KSel.Waste else null
                            CardView(
                                card = c,
                                faceUp = true,
                                width = cw,
                                modifier = Modifier
                                    .offset(x = if (fan) cw * 0.38f * i else 0.dp)
                                    .dragSource(drag, key) { CardView(c, true, cw) }
                                    .graphicsLayer { alpha = if (isTop && drag.source == KSel.Waste) 0f else 1f },
                                selected = isTop && sel == KSel.Waste,
                                onClick = if (isTop) ({ tapTarget(KSel.Waste) }) else null,
                            )
                        }
                    }
                    for (suit in 0 until 4) {
                        val r = s.foundations[suit]
                        CardSlot(
                            top = if (r > 0) Card(Suit.entries[suit], r) else null,
                            under = if (r > 1) Card(Suit.entries[suit], r - 1) else null,
                            width = cw,
                            drag = drag,
                            dragKey = if (r > 0) KSel.Found(suit) else null,
                            dropKey = Zone.Found(suit),
                            placeholder = Suit.entries[suit].symbol,
                            selected = sel == KSel.Found(suit),
                            onClick = { tapTarget(KSel.Found(suit)) },
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(gap), modifier = Modifier.fillMaxWidth()) {
                    val pileHeight = this@BoxWithConstraints.maxHeight - ch - 12.dp
                    for (c in 0 until 7) {
                        val selFrom = (sel as? KSel.Tab)?.takeIf { it.col == c }?.index
                        FannedPile(
                            cards = s.tableau[c],
                            width = cw,
                            maxHeight = pileHeight,
                            selectedFrom = selFrom,
                            drag = drag,
                            dragKey = { i -> if (autoRunning) null else KSel.Tab(c, i) },
                            dropKey = Zone.Tab(c),
                            onCardClick = { i -> if (s.tableau[c][i].up) tapTarget(KSel.Tab(c, i)) },
                            onPileClick = {
                                val cur = sel
                                if (cur != null && s.tableau[c].isEmpty()) {
                                    if (!commit(KlondikeRules.toTableau(s, cur, c))) sel = null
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
