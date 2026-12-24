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
import com.minipuzzle.app.ui.dropTarget
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.key
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import org.json.JSONObject

data class PyramidState(
    val pyramid: List<Card?>, // 28, row-major, null = removed
    val stock: List<Card>, // top = last
    val waste: List<Card>, // top = last
    val maxPasses: Int, // 0 = unlimited
    val pass: Int = 0,
    val moves: Int = 0,
) {
    val won get() = pyramid.all { it == null }
}

/** Selected card: index 0..27 in the pyramid, or WASTE. */
private const val WASTE = -1

object PyramidRules {
    fun rowOf(i: Int): Int {
        var r = 0
        while ((r + 1) * (r + 2) / 2 <= i) r++
        return r
    }

    fun children(i: Int): List<Int> {
        val r = rowOf(i)
        if (r == 6) return emptyList()
        val c = i - r * (r + 1) / 2
        val base = (r + 1) * (r + 2) / 2
        return listOf(base + c, base + c + 1)
    }

    fun fromJson(o: JSONObject) = PyramidState(
        pyramid = o.getJSONArray("pyramid").toCards(),
        stock = o.getJSONArray("stock").toCards(),
        waste = emptyList(),
        maxPasses = o.optInt("maxPasses", 0),
    )

    fun isOpen(s: PyramidState, i: Int) = s.pyramid[i] != null && children(i).all { s.pyramid[it] == null }

    fun cardAt(s: PyramidState, ref: Int): Card? = if (ref == WASTE) s.waste.lastOrNull() else s.pyramid[ref]

    fun available(s: PyramidState): List<Int> =
        (0 until 28).filter { isOpen(s, it) } + (if (s.waste.isNotEmpty()) listOf(WASTE) else emptyList())

    fun remove(s: PyramidState, refs: List<Int>): PyramidState {
        var p = s.pyramid
        var w = s.waste
        for (r in refs) {
            if (r == WASTE) w = w.dropLast(1) else p = p.toMutableList().also { it[r] = null }
        }
        return s.copy(pyramid = p, waste = w, moves = s.moves + 1)
    }

    fun canRedeal(s: PyramidState) = s.stock.isEmpty() && s.waste.isNotEmpty() && (s.maxPasses == 0 || s.pass + 1 < s.maxPasses)

    fun draw(s: PyramidState): PyramidState? = when {
        s.stock.isNotEmpty() -> s.copy(stock = s.stock.dropLast(1), waste = s.waste + s.stock.last(), moves = s.moves + 1)
        canRedeal(s) -> s.copy(stock = s.waste.reversed(), waste = emptyList(), pass = s.pass + 1, moves = s.moves + 1)
        else -> null
    }

    /** Returns a removable group (king or pair) if any exists. */
    fun findMove(s: PyramidState): List<Int>? {
        val av = available(s)
        av.firstOrNull { cardAt(s, it)?.rank == 13 }?.let { return listOf(it) }
        for (a in av.indices) for (b in a + 1 until av.size) {
            if ((cardAt(s, av[a])?.rank ?: 0) + (cardAt(s, av[b])?.rank ?: 0) == 13) return listOf(av[a], av[b])
        }
        return null
    }

    fun stuck(s: PyramidState) = !s.won && findMove(s) == null && draw(s) == null
}

@Composable
fun PyramidScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val history = remember { History(cb.restore { PyramidSave.decode(it) } ?: PyramidRules.fromJson(data)) }
    AutoSave(cb.onSave, history.state) { PyramidSave.encode(it) }
    val s = history.state
    var sel by remember { mutableStateOf<Int?>(null) }
    var hint by remember { mutableStateOf<List<Int>>(emptyList()) }
    var reported by remember { mutableStateOf(false) }

    if (s.won && !reported) {
        reported = true
        cb.onWin()
    }

    fun commit(next: PyramidState?) {
        if (next != null) {
            history.push(next)
            sel = null
            hint = emptyList()
        }
    }

    fun tap(ref: Int) {
        val card = PyramidRules.cardAt(s, ref) ?: return
        if (ref != WASTE && !PyramidRules.isOpen(s, ref)) return
        if (card.rank == 13) {
            commit(PyramidRules.remove(s, listOf(ref)))
            return
        }
        val cur = sel
        when {
            cur == null -> sel = ref
            cur == ref -> sel = null
            (PyramidRules.cardAt(s, cur)?.rank ?: 0) + card.rank == 13 -> commit(PyramidRules.remove(s, listOf(cur, ref)))
            else -> sel = ref
        }
    }

    fun usable(ref: Int) = PyramidRules.cardAt(s, ref) != null && (ref == WASTE || PyramidRules.isOpen(s, ref))
    fun pairs(a: Int, b: Int) = a != b && usable(a) && usable(b) &&
        (PyramidRules.cardAt(s, a)?.rank ?: 0) + (PyramidRules.cardAt(s, b)?.rank ?: 0) == 13

    val drag = remember { DragDropState() }
    drag.onStart = { sel = null; hint = emptyList() }
    drag.accept = { src, t -> pairs(src as Int, t as Int) }
    drag.onDrop = { src, t ->
        commit(PyramidRules.remove(s, listOf(src as Int, t as Int)))
        true
    }

    val passText = if (s.maxPasses == 0) "덱 무제한" else "덱 ${s.pass + 1}/${s.maxPasses}회차"
    GameScaffold(
        title = "피라미드",
        subtitle = "${level.label} · $passText · 남은 카드 ${s.pyramid.count { it != null }}",
        onBack = cb.onBack,
        background = PuzzleColors.Felt,
        bottomBarColor = PuzzleColors.FeltDark,
        bottomBar = {
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo(); sel = null }
                SmallAction("힌트") {
                    hint = PyramidRules.findMove(s) ?: emptyList()
                }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        },
    ) { pad ->
        DragHost(drag, Modifier.fillMaxSize().padding(pad)) {
        BoxWithConstraints(Modifier.fillMaxSize().padding(8.dp)) {
            val cw = minOf(maxWidth / 7.4f, (maxHeight - 40.dp) / (CARD_RATIO * 5.2f))
            val ch = cw * CARD_RATIO
            val stepX = cw * 1.05f
            val stepY = ch * 0.5f
            val pyramidWidth = stepX * 6 + cw
            Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.width(pyramidWidth).height(stepY * 6 + ch)) {
                    for (i in 0 until 28) {
                        val card = s.pyramid[i] ?: continue
                        key(i) {
                        val r = PyramidRules.rowOf(i)
                        val c = i - r * (r + 1) / 2
                        val open = PyramidRules.isOpen(s, i)
                        CardView(
                            card = card,
                            faceUp = true,
                            width = cw,
                            modifier = Modifier
                                .offset(x = stepX * (6 - r) / 2f + stepX * c, y = stepY * r)
                                .dropTarget(drag, if (open) i else null)
                                .dragSource(drag, if (open && card.rank != 13) i else null) { CardView(card, true, cw) }
                                .graphicsLayer { alpha = if (drag.source == i) 0f else 1f },
                            selected = sel == i || drag.hover == i,
                            hint = i in hint,
                            dimmed = !open,
                            onClick = { tap(i) },
                        )
                        }
                    }
                }
                Spacer(Modifier.height(18.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CardView(
                            card = s.stock.lastOrNull(),
                            faceUp = false,
                            width = cw * 1.15f,
                            placeholder = if (PyramidRules.canRedeal(s)) "↻" else "✕",
                            onClick = { commit(PyramidRules.draw(s)) },
                        )
                        Text("덱 ${s.stock.size}", color = Color.White, fontSize = 12.sp)
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        val wasteTop = s.waste.lastOrNull()
                        Box {
                            CardView(s.waste.getOrNull(s.waste.size - 2), true, cw * 1.15f)
                            CardView(
                            card = wasteTop,
                            faceUp = true,
                            width = cw * 1.15f,
                            modifier = Modifier
                                .dropTarget(drag, if (wasteTop != null) WASTE else null)
                                .dragSource(drag, if (wasteTop != null && wasteTop.rank != 13) WASTE else null) {
                                    CardView(wasteTop, true, cw * 1.15f)
                                }
                                .graphicsLayer { alpha = if (drag.source == WASTE) 0f else 1f },
                            selected = sel == WASTE || drag.hover == WASTE,
                            hint = WASTE in hint,
                            onClick = { tap(WASTE) },
                        )
                        }
                        Text("버림 ${s.waste.size}", color = Color.White, fontSize = 12.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))
                val info = when {
                    PyramidRules.stuck(s) -> "더 이상 치울 수 있는 카드가 없어요. 되돌리기를 해 보세요."
                    sel != null -> "합이 13이 되는 카드를 하나 더 고르세요"
                    else -> "합이 13인 두 장을 끌어서 겹치세요 · A=1 · J=11 · Q=12 · K=13 (K는 혼자 치워요)"
                }
                Text(info, color = Color.White, fontSize = 13.sp, modifier = Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
        }
    }

    if (s.won) {
        ResultDialog(
            title = "🎉 클리어!",
            message = "피라미드를 모두 치웠어요! (${s.moves}번 이동)",
            confirmText = "새 게임",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}
