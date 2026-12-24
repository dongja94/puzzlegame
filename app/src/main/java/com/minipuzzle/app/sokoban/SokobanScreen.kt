package com.minipuzzle.app.sokoban

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import com.minipuzzle.app.core.AutoSave
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

class SokobanLevel(val width: Int, val height: Int, val walls: Set<Int>, val floor: Set<Int>, val goals: Set<Int>)

data class SokobanState(val player: Int, val boxes: Set<Int>, val moves: Int = 0, val pushes: Int = 0, val lastDir: Int = 2)

object SokobanRules {
    fun parse(rows: List<String>): Pair<SokobanLevel, SokobanState> {
        val h = rows.size
        val w = rows.maxOf { it.length }
        val walls = mutableSetOf<Int>()
        val floor = mutableSetOf<Int>()
        val goals = mutableSetOf<Int>()
        val boxes = mutableSetOf<Int>()
        var player = 0
        for (y in 0 until h) for (x in 0 until w) {
            val i = y * w + x
            when (rows[y].getOrElse(x) { '_' }) {
                '#' -> walls += i
                ' ', '-' -> floor += i
                '.' -> { floor += i; goals += i }
                '$' -> { floor += i; boxes += i }
                '*' -> { floor += i; boxes += i; goals += i }
                '@' -> { floor += i; player = i }
                '+' -> { floor += i; goals += i; player = i }
            }
        }
        return SokobanLevel(w, h, walls, floor, goals) to SokobanState(player, boxes)
    }

    /** dir: 0=up 1=right 2=down 3=left */
    fun move(lv: SokobanLevel, s: SokobanState, dir: Int): SokobanState? {
        val d = when (dir) { 0 -> -lv.width; 1 -> 1; 2 -> lv.width; else -> -1 }
        val next = s.player + d
        if (next !in lv.floor) return null
        if (next in s.boxes) {
            val beyond = next + d
            if (beyond !in lv.floor || beyond in s.boxes) return null
            return s.copy(player = next, boxes = s.boxes - next + beyond, moves = s.moves + 1, pushes = s.pushes + 1, lastDir = dir)
        }
        return s.copy(player = next, moves = s.moves + 1, lastDir = dir)
    }

    fun solved(lv: SokobanLevel, s: SokobanState) = s.boxes.all { it in lv.goals }
}

/** Progress for "이어서 하기": player cell, box cells and the move counters. */
internal object SokobanSave {
    fun encode(s: SokobanState): JSONObject = JSONObject()
        .put("player", s.player)
        .put("boxes", JSONArray(s.boxes.sorted()))
        .put("moves", s.moves)
        .put("pushes", s.pushes)
        .put("lastDir", s.lastDir)

    fun decode(o: JSONObject, lv: SokobanLevel, initial: SokobanState): SokobanState {
        val a = o.getJSONArray("boxes")
        val boxes = (0 until a.length()).map { a.getInt(it) }.toSet()
        val player = o.getInt("player")
        require(player in lv.floor && boxes.all { it in lv.floor } && player !in boxes)
        require(boxes.size == initial.boxes.size)
        return SokobanState(player, boxes, o.optInt("moves"), o.optInt("pushes"), o.optInt("lastDir", 2).coerceIn(0, 3))
    }
}

@Composable
fun SokobanScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val rows = remember { data.getJSONArray("map").let { a -> (0 until a.length()).map { a.getString(it) } } }
    val (lv, initial) = remember { SokobanRules.parse(rows) }
    val history = remember { History(cb.restore { SokobanSave.decode(it, lv, initial) } ?: initial) }
    val s = history.state
    AutoSave(cb.onSave, s) { SokobanSave.encode(it) }
    val optimal = data.optInt("optimalPushes", 0)
    val solved = SokobanRules.solved(lv, s)
    var reported by remember { mutableStateOf(false) }

    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    // Always read the live state: the DPad/gesture lambdas may be memoized across recompositions.
    fun go(dir: Int) {
        val cur = history.state
        if (SokobanRules.solved(lv, cur)) return
        SokobanRules.move(lv, cur, dir)?.let { history.push(it) }
    }

    GameScaffold(
        title = "창고 정리",
        subtitle = "${level.label} · 이동 ${s.moves} · 밀기 ${s.pushes} (최소 $optimal)",
        onBack = cb.onBack,
        background = Color(0xFF3E3A36),
    ) { pad ->
      BoxWithConstraints(Modifier.fillMaxSize().padding(pad)) {
        val sideBySide = maxHeight < 480.dp
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "상자 ${s.boxes.count { it in lv.goals }}/${s.boxes.size}개 정리됨 · 화면을 밀어서 움직이세요",
                color = Color.White.copy(alpha = 0.8f),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 8.dp),
            )
            val board: @Composable (Modifier) -> Unit = { m ->
                BoxWithConstraints(
                    m
                        .padding(10.dp)
                        .pointerInput(s, solved) {
                            var total = Offset.Zero
                            detectDragGestures(
                                onDragStart = { total = Offset.Zero },
                                onDragEnd = {
                                    val (dx, dy) = total
                                    if (maxOf(abs(dx), abs(dy)) > 40f) {
                                        go(if (abs(dx) > abs(dy)) (if (dx > 0) 1 else 3) else (if (dy > 0) 2 else 0))
                                    }
                                },
                            ) { change, amount ->
                                change.consume()
                                total += amount
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    val cell = minOf(maxWidth / lv.width, maxHeight / lv.height)
                    Canvas(Modifier.size(cell * lv.width, cell * lv.height)) {
                        val c = size.width / lv.width
                        fun origin(i: Int) = Offset((i % lv.width) * c, (i / lv.width) * c)
                        for (i in lv.floor) {
                            drawRect(Color(0xFFE8DCC4), origin(i), Size(c, c))
                            drawRect(Color(0xFFD9CBB0), origin(i), Size(c, c), style = Stroke(1f))
                        }
                        for (i in lv.walls) {
                            drawRect(Color(0xFF7A4E2D), origin(i), Size(c, c))
                            drawRect(Color(0xFF94633D), origin(i) + Offset(c * 0.08f, c * 0.08f), Size(c * 0.84f, c * 0.38f))
                            drawRect(Color(0xFF94633D), origin(i) + Offset(c * 0.08f, c * 0.54f), Size(c * 0.84f, c * 0.38f))
                        }
                        for (i in lv.goals) {
                            val center = origin(i) + Offset(c / 2, c / 2)
                            drawCircle(Color(0xFFE85D4A), c * 0.18f, center)
                            drawCircle(Color(0xFFE85D4A), c * 0.3f, center, style = Stroke(c * 0.05f))
                        }
                        for (i in s.boxes) {
                            val onGoal = i in lv.goals
                            val o = origin(i) + Offset(c * 0.08f, c * 0.08f)
                            val sz = Size(c * 0.84f, c * 0.84f)
                            val main = if (onGoal) Color(0xFF4FB286) else Color(0xFFE0A030)
                            val dark = if (onGoal) Color(0xFF2E7D5B) else Color(0xFFA66F12)
                            drawRoundRect(main, o, sz, CornerRadius(c * 0.1f))
                            drawRoundRect(dark, o, sz, CornerRadius(c * 0.1f), style = Stroke(c * 0.07f))
                            drawLine(dark, o + Offset(c * 0.12f, c * 0.12f), o + Offset(sz.width - c * 0.12f, sz.height - c * 0.12f), c * 0.06f)
                            drawLine(dark, o + Offset(sz.width - c * 0.12f, c * 0.12f), o + Offset(c * 0.12f, sz.height - c * 0.12f), c * 0.06f)
                        }
                        // worker
                        val pc = origin(s.player) + Offset(c / 2, c / 2)
                        drawCircle(Color(0xFF1E3A5F), c * 0.36f, pc)
                        drawCircle(Color(0xFFFFD7A8), c * 0.24f, pc)
                        val eye = when (s.lastDir) { 0 -> Offset(0f, -1f); 1 -> Offset(1f, 0f); 2 -> Offset(0f, 1f); else -> Offset(-1f, 0f) }
                        val side = Offset(-eye.y, eye.x)
                        for (k in listOf(-1f, 1f)) {
                            drawCircle(Color.Black, c * 0.04f, pc + eye * (c * 0.1f) + side * (c * 0.09f * k))
                        }
                    }
                }
            }
            if (sideBySide) {
                // short window (split screen etc.): the d-pad goes beside the board instead of eating its height
                Row(Modifier.fillMaxWidth().weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    board(Modifier.fillMaxHeight().weight(1f))
                    DPad(onMove = ::go, button = 48.dp)
                    Spacer(Modifier.width(8.dp))
                }
            } else {
                board(Modifier.fillMaxWidth().weight(1f))
                DPad(onMove = ::go)
            }
            ActionBar(Modifier.background(Color(0xFF2E2A27))) {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo() }
                SmallAction("처음부터", enabled = history.canUndo) { history.reset(initial) }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
      }
    }

    if (solved) {
        val perfect = s.pushes <= optimal
        ResultDialog(
            title = if (perfect) "🏆 완벽해요!" else "🎉 정리 완료!",
            message = "이동 ${s.moves}회 · 밀기 ${s.pushes}회" +
                if (perfect) "\n최소 밀기 횟수로 풀었어요!" else "\n(최소 밀기 횟수는 ${optimal}회예요)",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}

@Composable
private fun DPad(onMove: (Int) -> Unit, button: Dp = 58.dp) {
    @Composable
    fun Btn(label: String, dir: Int) {
        FilledTonalButton(
            onClick = { onMove(dir) },
            modifier = Modifier.size(button),
            shape = RoundedCornerShape(14.dp),
            contentPadding = PaddingValues(0.dp),
        ) { Text(label, fontSize = 22.sp, fontWeight = FontWeight.Bold) }
    }
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(bottom = 6.dp)) {
        Btn("▲", 0)
        Row(horizontalArrangement = Arrangement.spacedBy(button)) {
            Btn("◀", 3)
            Btn("▶", 1)
        }
        Btn("▼", 2)
    }
}
