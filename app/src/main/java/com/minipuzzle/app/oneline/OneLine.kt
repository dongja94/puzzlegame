package com.minipuzzle.app.oneline

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.AutoSave
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.core.LocalGenerator
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.random.Random

/** A one-stroke board: [tiles] marks the cells that exist (others are holes). Cells are indexed y * w + x. */
class OneLinePuzzle(val w: Int, val h: Int, val tiles: BooleanArray, val start: Int, val solution: List<Int>) {
    val tileCount = tiles.count { it }

    fun isTile(c: Int) = c in tiles.indices && tiles[c]

    fun adjacent(a: Int, b: Int): Boolean {
        val ax = a % w
        val ay = a / w
        val bx = b % w
        val by = b / w
        return abs(ax - bx) + abs(ay - by) == 1
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("w", w)
        put("h", h)
        put("tiles", JSONArray().apply { for (y in 0 until h) put((0 until w).joinToString("") { x -> if (tiles[y * w + x]) "#" else "." }) })
        put("start", start)
        put("solution", JSONArray(solution))
    }

    companion object {
        fun fromJson(o: JSONObject): OneLinePuzzle {
            val w = o.getInt("w")
            val h = o.getInt("h")
            val rows = o.getJSONArray("tiles")
            val tiles = BooleanArray(w * h) { rows.getString(it / w)[it % w] == '#' }
            val sol = o.getJSONArray("solution").let { a -> (0 until a.length()).map { a.getInt(it) } }
            return OneLinePuzzle(w, h, tiles, o.getInt("start"), sol)
        }
    }
}

object OneLineRules {
    /**
     * The path after the finger touches [cell]: a tile already on the path cuts the path back to it (touching the
     * previous tile is a one-step retract), a free tile next to the end extends it. Anything else changes nothing.
     */
    fun touch(p: OneLinePuzzle, path: List<Int>, cell: Int): List<Int> {
        if (!p.isTile(cell)) return path
        val idx = path.indexOf(cell)
        if (idx >= 0) return if (idx == path.lastIndex) path else path.subList(0, idx + 1).toList()
        if (path.isNotEmpty() && p.adjacent(path.last(), cell)) return path + cell
        return path
    }

    fun solved(p: OneLinePuzzle, path: List<Int>) = path.size == p.tileCount

    /** Length of the longest prefix of [path] that agrees with the stored solution. */
    fun agreeing(p: OneLinePuzzle, path: List<Int>): Int {
        var k = 0
        while (k < path.size && k < p.solution.size && path[k] == p.solution[k]) k++
        return k
    }
}

object OneLineGen : LocalGenerator {
    override val rules =
        "시작 칸(동그라미)에서 손가락을 떼지 않고 옆 칸으로 이어 그려, 모든 칸을 한 번씩만 지나가세요. " +
            "지나온 칸으로 되돌아가면 길이 그만큼 지워지고, 손을 뗀 뒤에는 길의 끝이나 길 위의 칸에서 다시 이어 그릴 수 있어요."

    override fun levelInfo(level: Level): String = when (level) {
        Level.EASY -> "5×5 판 · 20칸 이상"
        Level.MEDIUM -> "7×7 판 · 40칸 이상"
        Level.HARD -> "9×9 판 · 65칸 이상"
    }

    class Spec(val size: Int, val minTiles: Int, val maxHoles: Int)

    fun spec(level: Level) = when (level) {
        Level.EASY -> Spec(5, 20, 4)
        Level.MEDIUM -> Spec(7, 40, 7)
        Level.HARD -> Spec(9, 65, 11)
    }

    override fun generate(level: Level, rnd: Random): JSONObject = build(level, rnd).toJson()

    fun build(level: Level, rnd: Random): OneLinePuzzle {
        val sp = spec(level)
        val deadline = System.nanoTime() + 300_000_000L
        var best: OneLinePuzzle? = null
        var bestScore = -1.0
        var found = 0
        var attempts = 0
        while (attempts < 400 && (best == null || (found < 8 && System.nanoTime() < deadline))) {
            attempts++
            val p = attempt(sp, rnd) ?: continue
            found++
            val sc = score(p)
            if (sc > bestScore) {
                best = p
                bestScore = sc
            }
        }
        return best ?: serpentine(sp.size)
    }

    /** More turns and a start away from the corners make a board less mechanical to fill. */
    private fun score(p: OneLinePuzzle): Double {
        val s = p.solution
        var turns = 0
        for (i in 1 until s.size - 1) if (s[i] - s[i - 1] != s[i + 1] - s[i]) turns++
        val sx = p.start % p.w
        val sy = p.start / p.w
        val corner = (sx == 0 || sx == p.w - 1) && (sy == 0 || sy == p.h - 1)
        val holes = p.w * p.h - p.tileCount
        return turns.toDouble() / s.size + (if (corner) 0.0 else 0.15) + (if (holes > 0) 0.1 else 0.0)
    }

    private fun serpentine(n: Int): OneLinePuzzle {
        val sol = (0 until n).flatMap { y -> if (y % 2 == 0) (0 until n).map { y * n + it } else (n - 1 downTo 0).map { y * n + it } }
        return OneLinePuzzle(n, n, BooleanArray(n * n) { true }, sol[0], sol)
    }

    private fun neighbours(n: Int, c: Int): IntArray {
        val x = c % n
        val y = c / n
        val out = ArrayList<Int>(4)
        if (y > 0) out += c - n
        if (x < n - 1) out += c + 1
        if (y < n - 1) out += c + n
        if (x > 0) out += c - 1
        return out.toIntArray()
    }

    /** Punch a few holes (keeping the rest connected), then look for a path through every remaining tile. */
    private fun attempt(sp: Spec, rnd: Random): OneLinePuzzle? {
        val n = sp.size
        val total = n * n
        val tiles = BooleanArray(total) { true }
        val holeCount = rnd.nextInt(0, minOf(sp.maxHoles, total - sp.minTiles) + 1)
        var placed = 0
        var guard = 0
        while (placed < holeCount && guard++ < 200) {
            val c = rnd.nextInt(total)
            if (!tiles[c]) continue
            tiles[c] = false
            if (connected(n, tiles)) placed++ else tiles[c] = true
        }
        // bipartite parity: a path through every tile needs the two colours to differ by at most one
        var black = 0
        var white = 0
        for (c in 0 until total) if (tiles[c]) { if (((c % n) + (c / n)) % 2 == 0) black++ else white++ }
        if (abs(black - white) > 1) return null
        val starts = (0 until total).filter { c ->
            tiles[c] && (black == white || (((c % n) + (c / n)) % 2 == 0) == (black > white))
        }.shuffled(rnd)
        for (s in starts.take(3)) {
            val path = search(n, tiles, s, rnd) ?: continue
            return OneLinePuzzle(n, n, tiles, s, path)
        }
        return null
    }

    private fun connected(n: Int, tiles: BooleanArray): Boolean {
        val first = tiles.indexOfFirst { it }
        if (first < 0) return false
        val seen = BooleanArray(tiles.size)
        val stack = ArrayDeque<Int>()
        stack += first
        seen[first] = true
        var count = 1
        while (stack.isNotEmpty()) {
            val c = stack.removeLast()
            for (nb in neighbours(n, c)) if (tiles[nb] && !seen[nb]) {
                seen[nb] = true
                count++
                stack += nb
            }
        }
        return count == tiles.count { it }
    }

    /** Depth-first search for a Hamiltonian path, Warnsdorff ordering with random tie-breaks and dead-end pruning. */
    private fun search(n: Int, tiles: BooleanArray, start: Int, rnd: Random): List<Int>? {
        val total = tiles.count { it }
        val free = tiles.copyOf()
        val nbs = Array(n * n) { neighbours(n, it) }
        val path = ArrayList<Int>(total)
        var budget = 40_000
        fun degree(c: Int) = nbs[c].count { free[it] }

        // a free tile with no free neighbours (and not next to the head) can never be reached;
        // more than one free tile with a single free neighbour means two path ends besides the head
        fun hopeless(head: Int): Boolean {
            var ones = 0
            for (c in free.indices) if (free[c]) {
                val nextToHead = nbs[c].contains(head)
                val d = degree(c)
                if (d == 0 && !nextToHead) return true
                if (d == 1 && !nextToHead && ++ones > 1) return true
            }
            return false
        }

        fun dfs(c: Int): Boolean {
            if (--budget < 0) return false
            free[c] = false
            path += c
            if (path.size == total) return true
            if (!hopeless(c)) {
                val opts = nbs[c].filter { free[it] }.map { it to (degree(it) * 10 + rnd.nextInt(10)) }.sortedBy { it.second }
                for ((nb, _) in opts) if (dfs(nb)) return true
            }
            path.removeAt(path.lastIndex)
            free[c] = true
            return false
        }
        return if (dfs(start)) path.toList() else null
    }
}

data class OneLineState(val path: List<Int>)

private val TrailA = Color(0xFF26A69A)
private val TrailB = Color(0xFF9CCC65)

/** Saved progress for "이어서 하기". */
internal data class OneLineProgress(val state: OneLineState, val hints: Int)

/** Progress for "이어서 하기": the path drawn so far and the hint count. */
internal object OneLineSave {
    fun encode(pr: OneLineProgress): JSONObject = JSONObject()
        .put("path", JSONArray(pr.state.path))
        .put("hints", pr.hints)

    fun decode(o: JSONObject, p: OneLinePuzzle): OneLineProgress {
        val a = o.getJSONArray("path")
        val path = (0 until a.length()).map { a.getInt(it) }
        // a real path: from the start tile, one neighbouring tile at a time, never twice on a tile
        require(path.isNotEmpty() && path[0] == p.start && path.all { p.isTile(it) } && path.toSet().size == path.size)
        require(path.zipWithNext().all { (x, y) -> p.adjacent(x, y) })
        return OneLineProgress(OneLineState(path), o.optInt("hints"))
    }
}

@Composable
fun OneLineScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val p = remember { OneLinePuzzle.fromJson(data) }
    val initial = remember { OneLineState(listOf(p.start)) }
    val restored = remember { cb.restore { OneLineSave.decode(it, p) } }
    val history = remember { History(restored?.state ?: initial) }
    val s = history.state
    val solved = OneLineRules.solved(p, s.path)
    var reported by remember { mutableStateOf(false) }
    var hintCells by remember { mutableStateOf<List<Int>>(emptyList()) }
    var hints by remember { mutableIntStateOf(restored?.hints ?: 0) }
    AutoSave(cb.onSave, OneLineProgress(s, hints)) { OneLineSave.encode(it) }
    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    fun hint() {
        val cur = history.state.path
        val k = OneLineRules.agreeing(p, cur).coerceAtLeast(1)
        if (k < cur.size) history.push(OneLineState(cur.subList(0, k).toList()))
        hintCells = p.solution.drop(k).take(3)
        hints++
    }

    GameScaffold(
        title = "한붓그리기",
        subtitle = "${level.label} · 남은 칸 ${p.tileCount - s.path.size}/${p.tileCount}",
        onBack = cb.onBack,
        background = Color(0xFFF3F6F4),
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "동그라미에서 시작해 모든 칸을 한 번씩 이어 그리세요",
                color = Color(0xFF455A64),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 8.dp),
            )
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).padding(14.dp), contentAlignment = Alignment.Center) {
                val cell = minOf(maxWidth / p.w, maxHeight / p.h)
                val cellPx = with(LocalDensity.current) { cell.toPx() }
                fun cellAt(o: Offset): Int? {
                    if (o.x < 0 || o.y < 0) return null
                    val cx = (o.x / cellPx).toInt()
                    val cy = (o.y / cellPx).toInt()
                    if (cx !in 0 until p.w || cy !in 0 until p.h) return null
                    return (cy * p.w + cx).takeIf { p.isTile(it) }
                }
                Canvas(
                    Modifier
                        .size(cell * p.w, cell * p.h)
                        .pointerInput(cellPx) {
                            awaitEachGesture {
                                val down = awaitFirstDown()
                                if (OneLineRules.solved(p, history.state.path)) return@awaitEachGesture
                                val before = history.state
                                var active = false
                                var last = down.position
                                // a stroke starts on a tile of the path (cutting back to it) or next to its end
                                cellAt(down.position)?.let { c ->
                                    val next = OneLineRules.touch(p, before.path, c)
                                    if (c in before.path || next != before.path) {
                                        active = true
                                        hintCells = emptyList()
                                        history.push(OneLineState(next))
                                    }
                                }
                                while (true) {
                                    val ev = awaitPointerEvent()
                                    val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                                    if (!ch.pressed) break
                                    if (!active) continue
                                    ch.consume()
                                    // walk along the finger's movement in small steps so fast swipes still go cell by cell
                                    val pos = ch.position
                                    val dist = hypot(pos.x - last.x, pos.y - last.y)
                                    val steps = ceil(dist / (cellPx * 0.2f)).toInt().coerceAtLeast(1)
                                    for (i in 1..steps) {
                                        val o = last + (pos - last) * (i.toFloat() / steps)
                                        val c = cellAt(o) ?: continue
                                        val cur = history.state.path
                                        if (c == cur.last()) continue
                                        val next = OneLineRules.touch(p, cur, c)
                                        if (next != cur) history.replace(OneLineState(next))
                                    }
                                    last = pos
                                }
                                // a stroke that changed nothing leaves no undo step behind
                                if (active && history.state == before) history.undo()
                            }
                        },
                ) {
                    val c = size.width / p.w
                    drawBoard(p, c)
                    drawTrail(p, s.path, c)
                    drawHints(p, hintCells.filter { it !in s.path }, c)
                }
            }
            ActionBar(Modifier.background(Color(0xFFDDE7E2))) {
                SmallAction("되돌리기", enabled = history.canUndo && !solved) {
                    history.undo()
                    hintCells = emptyList()
                }
                SmallAction("처음부터", enabled = s.path.size > 1 && !solved) {
                    history.push(initial)
                    hintCells = emptyList()
                }
                SmallAction("힌트", enabled = !solved) { hint() }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = if (hints == 0) "🏆 완벽해요!" else "🎉 완성!",
            message = "${p.tileCount}칸을 한 번에 이어 그렸어요." + if (hints > 0) "\n힌트 ${hints}회" else "",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}

private fun center(p: OneLinePuzzle, i: Int, c: Float) = Offset((i % p.w + 0.5f) * c, (i / p.w + 0.5f) * c)

private fun DrawScope.drawBoard(p: OneLinePuzzle, c: Float) {
    val inset = c * 0.06f
    for (i in 0 until p.w * p.h) if (p.tiles[i]) {
        val o = Offset((i % p.w) * c + inset, (i / p.w) * c + inset)
        drawRoundRect(Color(0xFFDCE3E8), o, Size(c - 2 * inset, c - 2 * inset), CornerRadius(c * 0.18f))
    }
}

private fun DrawScope.drawTrail(p: OneLinePuzzle, path: List<Int>, c: Float) {
    val inset = c * 0.06f
    val n = maxOf(p.tileCount - 1, 1)
    // filled tiles, colour drifting along the path
    for ((k, i) in path.withIndex()) {
        val col = lerp(TrailA, TrailB, k.toFloat() / n).copy(alpha = 0.45f)
        val o = Offset((i % p.w) * c + inset, (i / p.w) * c + inset)
        drawRoundRect(col, o, Size(c - 2 * inset, c - 2 * inset), CornerRadius(c * 0.18f))
    }
    // the stroke through the tile centres
    for (k in 1 until path.size) {
        val col = lerp(TrailA, TrailB, k.toFloat() / n)
        drawLine(col, center(p, path[k - 1], c), center(p, path[k], c), c * 0.26f, cap = StrokeCap.Round)
    }
    // start ring and the moving end
    val start = center(p, p.start, c)
    drawCircle(Color.White, c * 0.2f, start)
    drawCircle(TrailA, c * 0.2f, start, style = Stroke(c * 0.07f))
    if (path.size > 1) {
        val end = center(p, path.last(), c)
        drawCircle(lerp(TrailA, TrailB, (path.size - 1).toFloat() / n), c * 0.2f, end)
        drawCircle(Color.White, c * 0.08f, end)
    }
}

private fun DrawScope.drawHints(p: OneLinePuzzle, cells: List<Int>, c: Float) {
    val inset = c * 0.1f
    for (i in cells) {
        val o = Offset((i % p.w) * c + inset, (i / p.w) * c + inset)
        drawRoundRect(
            Color(0xFFFFB300),
            o,
            Size(c - 2 * inset, c - 2 * inset),
            CornerRadius(c * 0.16f),
            style = Stroke(c * 0.06f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(c * 0.12f, c * 0.08f))),
        )
    }
    for (k in 1 until cells.size) {
        drawLine(Color(0xFFFFB300).copy(alpha = 0.6f), center(p, cells[k - 1], c), center(p, cells[k], c), c * 0.08f, cap = StrokeCap.Round)
    }
}
