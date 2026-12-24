package com.minipuzzle.app.arrow

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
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
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.sin
import kotlin.random.Random

/** Directions: 0=up 1=right 2=down 3=left. */
internal val DX = intArrayOf(0, 1, 0, -1)
internal val DY = intArrayOf(-1, 0, 1, 0)

/**
 * One arrow line: [cells] (y*w+x) run from the tail to the head; [dir] is where the head points,
 * always the direction of the last segment.
 */
data class Arrow(val id: Int, val cells: List<Int>, val dir: Int, val color: Int)

/** [alive] = ids still on the board. Mistakes are kept outside so undo doesn't give them back. */
data class ArrowState(val alive: Set<Int>, val moves: Int = 0)

object ArrowRules {
    /** Owner id of every cell for the arrows in [alive], -1 when empty. */
    fun occupancy(w: Int, h: Int, arrows: List<Arrow>, alive: Set<Int>): IntArray {
        val occ = IntArray(w * h) { -1 }
        for (a in arrows) if (a.id in alive) for (c in a.cells) occ[c] = a.id
        return occ
    }

    /** Cells from just ahead of the head to the board edge. */
    fun ray(w: Int, h: Int, a: Arrow): List<Int> {
        val out = ArrayList<Int>()
        var x = a.cells.last() % w + DX[a.dir]
        var y = a.cells.last() / w + DY[a.dir]
        while (x in 0 until w && y in 0 until h) {
            out += y * w + x
            x += DX[a.dir]
            y += DY[a.dir]
        }
        return out
    }

    /** Free cells ahead of the head before the first other arrow, and whether the way out is clear. */
    fun look(w: Int, h: Int, occ: IntArray, a: Arrow): Pair<Int, Boolean> {
        val r = ray(w, h, a)
        for ((i, c) in r.withIndex()) if (occ[c] >= 0 && occ[c] != a.id) return i to false
        return r.size to true
    }

    fun canExit(w: Int, h: Int, occ: IntArray, a: Arrow) = look(w, h, occ, a).second

    fun parse(data: JSONObject): List<Arrow> {
        val arr = data.getJSONArray("arrows")
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            val cs = o.getJSONArray("cells")
            Arrow(i, (0 until cs.length()).map { cs.getInt(it) }, o.getInt("d"), o.getInt("c"))
        }
    }
}

object ArrowGen : LocalGenerator {
    override val rules =
        "화살표 줄을 머리가 가리키는 방향으로 밀면, 앞이 비어 있을 때 꼬리까지 따라 미끄러져 빠져나가요. " +
            "앞이 막혀 있으면 부딪혀 되돌아오고 실수가 하나 늘어요. 줄을 톡 누르면 그 줄과 나갈 길이 표시돼요. " +
            "모든 화살표를 내보내면 성공!"

    override fun levelInfo(level: Level) = when (level) {
        Level.EASY -> "6×6 판 · 짧은 화살표 · 실수 제한 없음"
        Level.MEDIUM -> "8×8 판 · 구불구불한 화살표 · 실수 5번까지"
        Level.HARD -> "10×10 판 · 긴 화살표가 빽빽 · 실수 3번까지"
    }

    const val COLORS = 10

    internal class Spec(val size: Int, val minLen: Int, val maxLen: Int, val limit: Int)

    internal fun spec(level: Level) = when (level) {
        Level.EASY -> Spec(6, 2, 4, 0)
        Level.MEDIUM -> Spec(8, 2, 6, 5)
        Level.HARD -> Spec(10, 2, 8, 3)
    }

    override fun generate(level: Level, rnd: Random): JSONObject {
        val sp = spec(level)
        val n = sp.size
        var best: List<Arrow>? = null
        var bestScore = Double.NEGATIVE_INFINITY
        repeat(24) {
            val arrows = build(sp, rnd)
            val filled = arrows.sumOf { it.cells.size }.toDouble() / (n * n)
            val occ = ArrowRules.occupancy(n, n, arrows, arrows.map { it.id }.toSet())
            val free = arrows.count { ArrowRules.canExit(n, n, occ, it) }.toDouble() / arrows.size
            // dense boards where only a few lines can leave at first
            val score = filled * 2 - free + if (filled >= 0.85) 1.0 else 0.0
            if (score > bestScore) {
                bestScore = score
                best = arrows
            }
        }
        // shuffle ids so the insertion order (which is a solution) isn't visible in the data
        val arrows = best!!.shuffled(rnd)
        return JSONObject()
            .put("w", n)
            .put("h", n)
            .put("limit", sp.limit)
            .put("arrows", JSONArray().also { a ->
                for (ar in arrows) a.put(
                    JSONObject().put("cells", JSONArray(ar.cells)).put("d", ar.dir).put("c", ar.color),
                )
            })
    }

    /**
     * Reverse construction. A line is only added when the ray from its head to the edge is clear of the lines
     * added before it (and of its own body); removing lines in reverse order then always works.
     * Afterwards tails are stretched into leftover holes as long as no later line's ray crosses them.
     */
    internal fun build(sp: Spec, rnd: Random): List<Arrow> {
        val n = sp.size
        val occ = IntArray(n * n) { -1 }
        val bodies = ArrayList<MutableList<Int>>()
        val dirs = ArrayList<Int>()
        val rays = ArrayList<Set<Int>>()
        fun inside(x: Int, y: Int) = x in 0 until n && y in 0 until n
        fun freeNeighbours(c: Int): Int = (0..3).count { d ->
            val x = c % n + DX[d]
            val y = c / n + DY[d]
            inside(x, y) && occ[y * n + x] < 0
        }

        var progress = true
        while (progress) {
            progress = false
            for (head in (0 until n * n).shuffled(rnd)) {
                if (occ[head] >= 0) continue
                for (d in (0..3).shuffled(rnd)) {
                    val hx = head % n
                    val hy = head / n
                    // ray must be empty right now
                    val ray = HashSet<Int>()
                    var x = hx + DX[d]
                    var y = hy + DY[d]
                    var ok = true
                    while (inside(x, y)) {
                        if (occ[y * n + x] >= 0) { ok = false; break }
                        ray += y * n + x
                        x += DX[d]
                        y += DY[d]
                    }
                    if (!ok) continue
                    val bx = hx - DX[d]
                    val by = hy - DY[d]
                    if (!inside(bx, by) || occ[by * n + bx] >= 0) continue
                    val path = mutableListOf(head, by * n + bx)
                    val target = sp.minLen + rnd.nextInt(sp.maxLen - sp.minLen + 1)
                    var lastDir = d
                    while (path.size < target) {
                        val cur = path.last()
                        val options = (0..3).mapNotNull { k ->
                            // walking from head towards tail, so the step direction is reversed
                            val nx = cur % n - DX[k]
                            val ny = cur / n - DY[k]
                            val c = ny * n + nx
                            if (inside(nx, ny) && occ[c] < 0 && c !in path && c !in ray) k to c else null
                        }
                        if (options.isEmpty()) break
                        // prefer bends, and cells that would otherwise become hard to fill
                        val pick = options.minByOrNull { (k, c) ->
                            (if (k != lastDir) 0.0 else 1.2) + freeNeighbours(c) * 0.5 + rnd.nextDouble() * 1.5
                        }!!
                        lastDir = pick.first
                        path += pick.second
                    }
                    val id = bodies.size
                    val cells = path.asReversed().toMutableList()
                    for (c in cells) occ[c] = id
                    bodies += cells
                    dirs += d
                    rays += ray
                    progress = true
                    break
                }
            }
        }

        // stretch tails into holes: the new cell must not be on this line's own ray or on the ray of any later line
        var grown = true
        while (grown) {
            grown = false
            for (hole in (0 until n * n).shuffled(rnd)) {
                if (occ[hole] >= 0) continue
                val hx = hole % n
                val hy = hole / n
                val cands = (0..3).mapNotNull { d ->
                    val x = hx + DX[d]
                    val y = hy + DY[d]
                    if (!inside(x, y)) return@mapNotNull null
                    val id = occ[y * n + x]
                    if (id < 0 || bodies[id].first() != y * n + x || bodies[id].size >= sp.maxLen + 2) return@mapNotNull null
                    if (hole in rays[id]) return@mapNotNull null
                    if ((id + 1 until bodies.size).any { hole in rays[it] }) return@mapNotNull null
                    id
                }
                if (cands.isEmpty()) continue
                val id = cands[rnd.nextInt(cands.size)]
                bodies[id].add(0, hole)
                occ[hole] = id
                grown = true
            }
        }

        return bodies.indices.map { Arrow(it, bodies[it].toList(), dirs[it], rnd.nextInt(COLORS)) }
            .let { recolor(it, n, rnd) }
    }

    /** Neighbouring lines get different colours so tangles stay readable. */
    private fun recolor(arrows: List<Arrow>, n: Int, rnd: Random): List<Arrow> {
        val owner = IntArray(n * n) { -1 }
        for (a in arrows) for (c in a.cells) owner[c] = a.id
        val colors = IntArray(arrows.size) { -1 }
        for (a in arrows) {
            val used = HashSet<Int>()
            for (c in a.cells) for (d in 0..3) {
                val x = c % n + DX[d]
                val y = c / n + DY[d]
                if (x in 0 until n && y in 0 until n) {
                    val o = owner[y * n + x]
                    if (o >= 0 && o != a.id && colors[o] >= 0) used += colors[o]
                }
            }
            val free = (0 until COLORS).filter { it !in used }
            colors[a.id] = if (free.isEmpty()) rnd.nextInt(COLORS) else free[rnd.nextInt(free.size)]
        }
        return arrows.map { it.copy(color = colors[it.id]) }
    }
}

private val LineColors = listOf(
    Color(0xFFE53935), Color(0xFF1E88E5), Color(0xFF43A047), Color(0xFFFB8C00), Color(0xFF8E24AA),
    Color(0xFF00ACC1), Color(0xFFD81B60), Color(0xFF6D4C41), Color(0xFF3949AB), Color(0xFF7CB342),
)

/** Saved progress for "이어서 하기". */
internal data class ArrowProgress(val state: ArrowState, val mistakes: Int, val hints: Int)

/** Progress for "이어서 하기": the lines still on the board, the move count and the mistake / hint counters. */
internal object ArrowSave {
    fun encode(p: ArrowProgress): JSONObject = JSONObject()
        .put("alive", JSONArray(p.state.alive.sorted()))
        .put("moves", p.state.moves)
        .put("mistakes", p.mistakes)
        .put("hints", p.hints)

    fun decode(o: JSONObject, arrows: List<Arrow>): ArrowProgress {
        val ids = arrows.map { it.id }.toSet()
        val a = o.getJSONArray("alive")
        val alive = (0 until a.length()).map { a.getInt(it) }.toSet()
        require(alive.all { it in ids })
        return ArrowProgress(ArrowState(alive, o.optInt("moves")), o.optInt("mistakes"), o.optInt("hints"))
    }
}

@Composable
fun ArrowScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val w = remember { data.getInt("w") }
    val h = remember { data.getInt("h") }
    val limit = remember { data.optInt("limit", 0) }
    val arrows = remember { ArrowRules.parse(data) }
    val initial = remember { ArrowState(arrows.map { it.id }.toSet()) }
    val restored = remember { cb.restore { ArrowSave.decode(it, arrows) } }
    val history = remember { History(restored?.state ?: initial) }
    val s = history.state
    var mistakes by remember { mutableIntStateOf(restored?.mistakes ?: 0) }
    var hints by remember { mutableIntStateOf(restored?.hints ?: 0) }
    val progress = ArrowProgress(s, mistakes, hints)
    AutoSave(cb.onSave, progress) { ArrowSave.encode(it) }
    val solved = s.alive.isEmpty()
    val lost = !solved && limit > 0 && mistakes >= limit
    var reported by remember { mutableStateOf(false) }
    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    val scope = rememberCoroutineScope()
    // progress (in cells) of lines that are sliding out or bouncing; shake offsets of wrong-way swipes
    val prog = remember { mutableStateMapOf<Int, Float>() }
    val shake = remember { mutableStateMapOf<Int, Float>() }
    var focus by remember { mutableStateOf<Int?>(null) }
    var focusIsHint by remember { mutableStateOf(false) }
    var focusJob by remember { mutableStateOf<Job?>(null) }

    fun showFocus(id: Int, hint: Boolean) {
        focusJob?.cancel()
        focus = id
        focusIsHint = hint
        focusJob = scope.launch {
            delay(1600)
            focus = null
        }
    }

    // read the live state: pointer handlers are installed once
    fun swipe(id: Int, dir: Int) {
        val cur = history.state
        if (id !in cur.alive || id in prog || cur.alive.isEmpty()) return
        if (limit > 0 && mistakes >= limit) return
        val a = arrows[id]
        if (dir != a.dir) {
            scope.launch {
                animate(0f, 1f, animationSpec = tween(320, easing = LinearEasing)) { v, _ ->
                    shake[id] = (sin(v * PI * 4) * (1 - v) * 0.12).toFloat()
                }
                shake.remove(id)
            }
            return
        }
        val occ = ArrowRules.occupancy(w, h, arrows, cur.alive)
        val (steps, clear) = ArrowRules.look(w, h, occ, a)
        if (clear) {
            history.push(cur.copy(alive = cur.alive - id, moves = cur.moves + 1))
            if (focus == id) focus = null
            val target = steps + a.cells.size + 0.5f
            scope.launch {
                prog[id] = 0f
                animate(0f, target, animationSpec = tween((140 + 55 * target).toInt(), easing = FastOutSlowInEasing)) { v, _ ->
                    prog[id] = v
                }
                prog.remove(id)
            }
        } else {
            mistakes++
            val reach = steps + 0.3f
            scope.launch {
                prog[id] = 0f
                animate(0f, reach, animationSpec = tween((90 + 60 * reach).toInt(), easing = FastOutSlowInEasing)) { v, _ ->
                    prog[id] = v
                }
                animate(reach, 0f, animationSpec = tween((120 + 60 * reach).toInt(), easing = FastOutSlowInEasing)) { v, _ ->
                    prog[id] = v
                }
                prog.remove(id)
            }
            showFocus(id, false)
        }
    }

    fun hint() {
        val cur = history.state
        val occ = ArrowRules.occupancy(w, h, arrows, cur.alive)
        val a = arrows.firstOrNull { it.id in cur.alive && it.id !in prog && ArrowRules.canExit(w, h, occ, it) } ?: return
        hints++
        showFocus(a.id, true)
    }

    fun restart() {
        history.reset(initial)
        mistakes = 0
        focus = null
    }

    val lifeText = if (limit > 0) "실수 $mistakes/$limit" else "실수 $mistakes"
    GameScaffold(
        title = "화살표 탈출",
        subtitle = "${level.label} · 남은 화살표 ${s.alive.size}개 · $lifeText",
        onBack = cb.onBack,
        background = Color(0xFFECE7DD),
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "화살표 방향으로 밀어서 내보내세요 · 누르면 나갈 길 보기",
                color = Color(0xFF5D4037),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 8.dp),
            )
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).padding(12.dp), contentAlignment = Alignment.Center) {
                val cell = minOf(maxWidth / w, maxHeight / h)
                val cellPx = with(LocalDensity.current) { cell.toPx() }
                fun arrowAt(o: Offset): Int? {
                    val cx = (o.x / cellPx).toInt()
                    val cy = (o.y / cellPx).toInt()
                    if (cx !in 0 until w || cy !in 0 until h) return null
                    val occ = ArrowRules.occupancy(w, h, arrows, history.state.alive)
                    return occ[cy * w + cx].takeIf { it >= 0 }
                }
                Canvas(
                    Modifier
                        .size(cell * w, cell * h)
                        .clipToBounds()
                        .pointerInput(cellPx) {
                            detectTapGestures { o -> arrowAt(o)?.let { showFocus(it, false) } }
                        }
                        .pointerInput(cellPx) {
                            var start = Offset.Zero
                            var total = Offset.Zero
                            detectDragGestures(
                                onDragStart = {
                                    start = it
                                    total = Offset.Zero
                                },
                                onDragEnd = {
                                    val id = arrowAt(start)
                                    if (id != null && maxOf(abs(total.x), abs(total.y)) > cellPx * 0.3f) {
                                        val dir = if (abs(total.x) > abs(total.y)) (if (total.x > 0) 1 else 3) else (if (total.y > 0) 2 else 0)
                                        swipe(id, dir)
                                    }
                                },
                            ) { change, amount ->
                                change.consume()
                                total += amount
                            }
                        },
                ) {
                    val c = size.width / w
                    drawBoard(w, h, c)
                    val occ = ArrowRules.occupancy(w, h, arrows, s.alive)
                    focus?.let { id -> if (id in s.alive) drawExitPath(w, h, c, arrows[id], occ, focusIsHint) }
                    for (a in arrows) {
                        val p = prog[a.id]
                        if (a.id !in s.alive && p == null) continue
                        drawArrow(w, c, a, p ?: 0f, shake[a.id] ?: 0f, highlighted = focus == a.id, hint = focusIsHint)
                    }
                }
            }
            ActionBar(Modifier.background(Color(0xFFD7CCC8))) {
                SmallAction("되돌리기", enabled = history.canUndo && !lost) { history.undo() }
                SmallAction("처음부터", enabled = history.canUndo || s != initial || mistakes > 0) { restart() }
                SmallAction("힌트", enabled = !solved && !lost) { hint() }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = if (mistakes == 0) "🏆 완벽해요!" else "🎉 모두 빠져나갔어요!",
            message = "화살표 ${arrows.size}개를 모두 내보냈어요.\n실수 ${mistakes}회 · 힌트 ${hints}회",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    } else if (lost) {
        ResultDialog(
            title = "💥 실수가 너무 많아요",
            message = "막힌 화살표를 ${limit}번 밀었어요. 같은 판을 다시 하거나 새 문제를 풀어 보세요.",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "다시 하기",
            onDismiss = { restart() },
        )
    }
}

private fun DrawScope.drawBoard(w: Int, h: Int, c: Float) {
    drawRect(Color(0xFFFBF8F1))
    for (y in 0 until h) for (x in 0 until w) {
        drawCircle(Color(0xFFD7CFC0), c * 0.06f, Offset((x + 0.5f) * c, (y + 0.5f) * c))
    }
    drawRect(Color(0xFFBCAAA4), style = Stroke(c * 0.05f))
}

private fun centre(w: Int, c: Float, cell: Int) = Offset((cell % w + 0.5f) * c, (cell / w + 0.5f) * c)

/** Dotted way out from the head; the first blocking cell gets a red ring. */
private fun DrawScope.drawExitPath(w: Int, h: Int, c: Float, a: Arrow, occ: IntArray, hint: Boolean) {
    val ray = ArrowRules.ray(w, h, a)
    val ok = if (hint) Color(0xFF2E7D32) else Color(0xFF455A64)
    for (cell in ray) {
        val o = occ[cell]
        if (o >= 0 && o != a.id) {
            drawCircle(Color(0xFFE53935), c * 0.42f, centre(w, c, cell), style = Stroke(c * 0.08f))
            return
        }
        drawCircle(ok.copy(alpha = 0.55f), c * 0.09f, centre(w, c, cell))
    }
}

/**
 * Draws a line slid [p] cells along its own path: the tail follows the body, the head runs straight on
 * past the old head. [shakeAmt] nudges it sideways for a wrong-way swipe.
 */
private fun DrawScope.drawArrow(w: Int, c: Float, a: Arrow, p: Float, shakeAmt: Float, highlighted: Boolean, hint: Boolean) {
    val n = a.cells.size
    val head = centre(w, c, a.cells.last())
    val u = Offset(DX[a.dir].toFloat(), DY[a.dir].toFloat())
    val perp = Offset(-u.y, u.x)
    val nudge = perp * (shakeAmt * c)
    fun pt(i: Int): Offset = if (i < n) centre(w, c, a.cells[i]) else head + u * ((i - n + 1) * c)
    fun at(t: Float): Offset {
        val i = floor(t).toInt()
        val f = t - i
        val a0 = pt(i)
        val a1 = pt(i + 1)
        return a0 + (a1 - a0) * f
    }
    val t0 = p
    val t1 = p + n - 1
    val path = Path()
    val s0 = at(t0) + nudge
    path.moveTo(s0.x, s0.y)
    var i = floor(t0).toInt() + 1
    while (i < t1) {
        val q = pt(i) + nudge
        path.lineTo(q.x, q.y)
        i++
    }
    val tip = at(t1) + nudge
    path.lineTo(tip.x, tip.y)

    val color = LineColors[a.color % LineColors.size]
    val width = c * 0.34f
    if (highlighted) {
        val glow = if (hint) Color(0xFF66BB6A) else Color(0xFFFFD54F)
        drawPath(path, glow, style = Stroke(width * 1.9f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
    drawPath(path, Color.Black.copy(alpha = 0.12f), style = Stroke(width * 1.15f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawPath(path, color, style = Stroke(width, cap = StrokeCap.Round, join = StrokeJoin.Round))
    // tail dot
    drawCircle(Color.White.copy(alpha = 0.7f), width * 0.22f, s0)
    // arrowhead
    val front = tip + u * (c * 0.42f)
    val back = tip - u * (c * 0.06f)
    val head3 = Path().apply {
        moveTo(front.x, front.y)
        val l = back + perp * (c * 0.33f)
        val r = back - perp * (c * 0.33f)
        lineTo(l.x, l.y)
        lineTo(r.x, r.y)
        close()
    }
    drawPath(head3, color)
    drawPath(head3, Color.Black.copy(alpha = 0.18f), style = Stroke(c * 0.025f, join = StrokeJoin.Round))
}
