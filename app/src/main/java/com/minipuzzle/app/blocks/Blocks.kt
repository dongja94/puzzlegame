package com.minipuzzle.app.blocks

import android.content.Context
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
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
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt
import kotlin.random.Random

// ---------------------------------------------------------------- shapes

/** One fixed orientation of a piece. Cells are (x, y) with the top-left at (0, 0). */
class BlockShape(val id: Int, val family: Int, val group: Int, val cells: List<Pair<Int, Int>>) {
    val w = cells.maxOf { it.first } + 1
    val h = cells.maxOf { it.second } + 1
}

object BlockShapes {
    /** 0 = small, 1 = medium, 2 = big. */
    private class Family(val group: Int, val base: List<Pair<Int, Int>>, val mirror: Boolean = false)

    private fun norm(c: List<Pair<Int, Int>>): List<Pair<Int, Int>> {
        val mx = c.minOf { it.first }
        val my = c.minOf { it.second }
        return c.map { (x, y) -> (x - mx) to (y - my) }.sortedWith(compareBy({ it.second }, { it.first }))
    }

    private fun rot(c: List<Pair<Int, Int>>) = norm(c.map { (x, y) -> -y to x })
    private fun mir(c: List<Pair<Int, Int>>) = norm(c.map { (x, y) -> -x to y })

    private fun orientations(base: List<Pair<Int, Int>>, mirror: Boolean): List<List<Pair<Int, Int>>> {
        val out = LinkedHashSet<List<Pair<Int, Int>>>()
        var c = norm(base)
        repeat(4) {
            out += c
            if (mirror) out += mir(c)
            c = rot(c)
        }
        return out.toList()
    }

    private val familyDefs = listOf(
        Family(0, listOf(0 to 0)), // dot
        Family(0, listOf(0 to 0, 1 to 0)), // domino
        Family(0, listOf(0 to 0, 1 to 0, 2 to 0)), // straight 3
        Family(0, listOf(0 to 0, 1 to 0, 0 to 1)), // small corner
        Family(1, listOf(0 to 0, 1 to 0, 2 to 0, 3 to 0)), // straight 4
        Family(1, listOf(0 to 0, 1 to 0, 0 to 1, 1 to 1)), // 2x2
        Family(1, listOf(0 to 0, 0 to 1, 0 to 2, 1 to 2), mirror = true), // L / J
        Family(1, listOf(0 to 0, 1 to 0, 2 to 0, 1 to 1)), // T
        Family(1, listOf(1 to 0, 2 to 0, 0 to 1, 1 to 1), mirror = true), // S / Z
        Family(2, listOf(0 to 0, 1 to 0, 2 to 0, 3 to 0, 4 to 0)), // straight 5
        Family(2, (0..2).flatMap { y -> (0..2).map { x -> x to y } }), // 3x3
        Family(2, listOf(0 to 0, 0 to 1, 0 to 2, 1 to 2, 2 to 2)), // big corner
        Family(2, (0..1).flatMap { y -> (0..2).map { x -> x to y } }), // 2x3
    )

    val all: List<BlockShape>
    /** Shape ids of each family. */
    val families: List<List<Int>>
    /** Family indices of each group. */
    val groups: List<List<Int>>

    init {
        val list = mutableListOf<BlockShape>()
        val fams = mutableListOf<List<Int>>()
        for ((f, def) in familyDefs.withIndex()) {
            val ids = mutableListOf<Int>()
            for (o in orientations(def.base, def.mirror)) {
                ids += list.size
                list += BlockShape(list.size, f, def.group, o)
            }
            fams += ids
        }
        all = list
        families = fams
        groups = (0..2).map { g -> familyDefs.indices.filter { familyDefs[it].group == g } }
    }

    /** The shape with exactly these cells (any order, any offset), for tests. */
    fun find(cells: List<Pair<Int, Int>>): BlockShape = all.first { it.cells == norm(cells) }
}

// ---------------------------------------------------------------- rules

const val BOARD = 8
/** Board value for the stones pre-placed on hard. */
const val STONE = 100

data class BlocksParams(
    val seed: Long,
    val target: Int,
    val prefill: Int,
    /** Weights of the small / medium / big groups. */
    val weights: List<Int>,
    /** Make sure at least one dealt piece fits (when any piece can fit). */
    val guarantee: Boolean,
)

/**
 * [board]: 64 cells, 0 = empty, family+1 = block, [STONE] = stone.
 * [tray]: three shape ids, -1 for a slot already used. [deals] = sets dealt so far.
 */
data class BlocksState(
    val board: List<Int>,
    val tray: List<Int>,
    val deals: Int,
    val score: Int = 0,
    val combo: Int = 0,
    val placed: Int = 0,
)

class PlaceResult(val state: BlocksState, val cleared: List<Pair<Int, Int>>, val lines: Int, val gained: Int)

object BlocksRules {
    fun canPlace(board: List<Int>, shape: BlockShape, x: Int, y: Int): Boolean = shape.cells.all { (cx, cy) ->
        val px = x + cx
        val py = y + cy
        px in 0 until BOARD && py in 0 until BOARD && board[py * BOARD + px] == 0
    }

    fun fitsAnywhere(board: List<Int>, shape: BlockShape): Boolean =
        (0..BOARD - shape.h).any { y -> (0..BOARD - shape.w).any { x -> canPlace(board, shape, x, y) } }

    fun fullRows(board: List<Int>) = (0 until BOARD).filter { r -> (0 until BOARD).all { c -> board[r * BOARD + c] != 0 } }
    fun fullCols(board: List<Int>) = (0 until BOARD).filter { c -> (0 until BOARD).all { r -> board[r * BOARD + c] != 0 } }

    /** Cells that full rows/columns would clear. */
    fun clearCells(board: List<Int>): Set<Int> {
        val out = LinkedHashSet<Int>()
        for (r in fullRows(board)) for (c in 0 until BOARD) out += r * BOARD + c
        for (c in fullCols(board)) for (r in 0 until BOARD) out += r * BOARD + c
        return out
    }

    /** 1 line 20, 2 lines 60, 3 lines 120, 4 lines 200 … */
    fun lineBonus(lines: Int) = 10 * lines * (lines + 1)

    /** Extra points for the 2nd, 3rd … clearing placement in a row. */
    fun comboBonus(combo: Int, lines: Int) = if (lines > 0 && combo >= 2) 10 * (combo - 1) * lines else 0

    fun withShape(board: List<Int>, shape: BlockShape, x: Int, y: Int): List<Int> {
        val b = board.toMutableList()
        for ((cx, cy) in shape.cells) b[(y + cy) * BOARD + x + cx] = shape.family + 1
        return b
    }

    fun place(p: BlocksParams, s: BlocksState, slot: Int, x: Int, y: Int): PlaceResult? {
        val id = s.tray.getOrElse(slot) { -1 }
        if (id < 0) return null
        val shape = BlockShapes.all[id]
        if (!canPlace(s.board, shape, x, y)) return null
        val b = withShape(s.board, shape, x, y).toMutableList()
        val lines = fullRows(b).size + fullCols(b).size
        val clear = clearCells(b)
        val cleared = clear.map { it to b[it] }
        for (i in clear) b[i] = 0
        val combo = if (lines > 0) s.combo + 1 else 0
        val gained = shape.cells.size + lineBonus(lines) + comboBonus(combo, lines)
        var tray = s.tray.toMutableList().also { it[slot] = -1 }.toList()
        var deals = s.deals
        if (tray.all { it < 0 }) {
            tray = deal(p, b, deals)
            deals++
        }
        val next = s.copy(board = b, tray = tray, deals = deals, score = s.score + gained, combo = combo, placed = s.placed + 1)
        return PlaceResult(next, cleared, lines, gained)
    }

    fun gameOver(s: BlocksState): Boolean = s.tray.filter { it >= 0 }.none { fitsAnywhere(s.board, BlockShapes.all[it]) }

    /** Deal number [k] (0-based); the same seed, board and k always give the same pieces. */
    fun deal(p: BlocksParams, board: List<Int>, k: Int): List<Int> {
        val rnd = Random(p.seed * 1_000_003L + k * 7919L + 17)
        val total = p.weights.sum()
        fun pick(): Int {
            var r = rnd.nextInt(total)
            var g = 0
            while (r >= p.weights[g]) {
                r -= p.weights[g]
                g++
            }
            val fam = BlockShapes.groups[g].random(rnd)
            return BlockShapes.families[fam].random(rnd)
        }
        val t = MutableList(3) { pick() }
        if (p.guarantee && t.none { fitsAnywhere(board, BlockShapes.all[it]) }) {
            val fitting = BlockShapes.all.filter { fitsAnywhere(board, it) }
            if (fitting.isNotEmpty()) {
                val pool = fitting.filter { it.group == 0 }.ifEmpty { fitting }
                t[rnd.nextInt(3)] = pool.random(rnd).id
            }
        }
        return t
    }

    fun initial(p: BlocksParams): BlocksState {
        val rnd = Random(p.seed)
        val board = MutableList(BOARD * BOARD) { 0 }
        var tries = 0
        var left = p.prefill
        while (left > 0 && tries++ < 500) {
            val i = rnd.nextInt(BOARD * BOARD)
            if (board[i] != 0) continue
            board[i] = STONE
            // never start with a full line, and keep each line far from full
            val r = i / BOARD
            val c = i % BOARD
            val rowCount = (0 until BOARD).count { board[r * BOARD + it] != 0 }
            val colCount = (0 until BOARD).count { board[it * BOARD + c] != 0 }
            if (rowCount > 2 || colCount > 2) {
                board[i] = 0
                continue
            }
            left--
        }
        return BlocksState(board, deal(p, board, 0), 1)
    }
}

// ---------------------------------------------------------------- generator

object BlocksGen : LocalGenerator {
    override val rules =
        "아래에 나오는 블록 3개를 끌어다 8×8 판에 놓으세요. 가로나 세로 한 줄이 꽉 차면 터지면서 점수를 얻어요. " +
            "여러 줄을 한 번에 지우거나 연달아 지우면(콤보) 보너스! 블록은 돌릴 수 없고, 3개를 다 쓰면 새 블록이 나와요. " +
            "놓을 곳이 없으면 게임 끝 · 목표 점수를 넘기면 클리어예요."

    override fun levelInfo(level: Level): String = when (level) {
        Level.EASY -> "목표 1,500점 · 작은 블록 위주 · 놓을 곳 있는 블록 보장 · 되돌리기"
        Level.MEDIUM -> "목표 3,000점 · 보통 블록 구성"
        Level.HARD -> "목표 5,000점 · 큰 블록이 자주 나옴 · 시작부터 돌 6칸"
    }

    fun params(level: Level, seed: Long): BlocksParams = when (level) {
        Level.EASY -> BlocksParams(seed, 1500, 0, listOf(5, 3, 1), true)
        Level.MEDIUM -> BlocksParams(seed, 3000, 0, listOf(3, 4, 2), false)
        Level.HARD -> BlocksParams(seed, 5000, 6, listOf(2, 4, 4), false)
    }

    override fun generate(level: Level, rnd: Random): JSONObject {
        val p = params(level, rnd.nextLong())
        return JSONObject()
            .put("level", level.key)
            .put("seed", p.seed)
            .put("target", p.target)
            .put("prefill", p.prefill)
            .put("weights", JSONArray(p.weights))
            .put("guarantee", p.guarantee)
    }

    fun parse(data: JSONObject): BlocksParams {
        val w = data.getJSONArray("weights")
        return BlocksParams(
            seed = data.getLong("seed"),
            target = data.getInt("target"),
            prefill = data.getInt("prefill"),
            weights = (0 until w.length()).map { w.getInt(it) },
            guarantee = data.getBoolean("guarantee"),
        )
    }
}

// ---------------------------------------------------------------- screen

private val Palette = listOf(
    Color(0xFFFFC94A), Color(0xFF4FC3F7), Color(0xFF7CDB6E), Color(0xFFFF8A65),
    Color(0xFFBA7CFF), Color(0xFFFFE066), Color(0xFF4DD0B8), Color(0xFFFF6FA5),
    Color(0xFF6C8CFF), Color(0xFFFF5C5C), Color(0xFF3FD27A), Color(0xFFFFA94D),
    Color(0xFF59D8FF),
)
private val StoneColor = Color(0xFF8E96A8)

private fun blockColor(v: Int): Color = if (v >= STONE) StoneColor else Palette[(v - 1) % Palette.size]

private fun DrawScope.drawBlock(color: Color, tl: Offset, size: Float, alpha: Float = 1f) {
    val inset = size * 0.045f
    val o = tl + Offset(inset, inset)
    val s = size - inset * 2
    val r = CornerRadius(s * 0.18f)
    val dark = Color(color.red * 0.68f, color.green * 0.68f, color.blue * 0.68f)
    drawRoundRect(dark, o, Size(s, s), r, alpha = alpha)
    drawRoundRect(color, o, Size(s, s * 0.86f), r, alpha = alpha)
    drawRoundRect(lerp(color, Color.White, 0.5f), o + Offset(s * 0.16f, s * 0.1f), Size(s * 0.68f, s * 0.13f), CornerRadius(s * 0.07f), alpha = alpha * 0.85f)
}

private class BlocksLayout(val cell: Float, val board: Rect, val tray: Rect, val slots: List<Rect>) {
    val trayCell = minOf(cell * 0.56f, slots.minOf { minOf(it.width, it.height) } * 0.86f / 5f)
}

private fun computeLayout(w: Float, h: Float, pad: Float): BlocksLayout {
    if (w > h * 1.1f) {
        val cell = minOf((h - 2 * pad) / 8f, (w - 3 * pad) / (8f + 3.6f))
        val bs = cell * 8
        val trayW = minOf(w - 3 * pad - bs, cell * 4.5f)
        val left = (w - bs - pad - trayW) / 2
        val top = (h - bs) / 2
        val board = Rect(left, top, left + bs, top + bs)
        val tray = Rect(board.right + pad, top, board.right + pad + trayW, top + bs)
        val sh = tray.height / 3
        return BlocksLayout(cell, board, tray, (0..2).map { Rect(tray.left, tray.top + it * sh, tray.right, tray.top + (it + 1) * sh) })
    }
    val cell = minOf((w - 2 * pad) / 8f, (h - 3 * pad) / (8f + 3.4f))
    val bs = cell * 8
    val trayH = minOf(h - 3 * pad - bs, cell * 4f)
    val top = (h - bs - pad - trayH) / 2
    val left = (w - bs) / 2
    val board = Rect(left, top, left + bs, top + bs)
    val tray = Rect(pad, board.bottom + pad, w - pad, board.bottom + pad + trayH)
    val sw = tray.width / 3
    return BlocksLayout(cell, board, tray, (0..2).map { Rect(tray.left + it * sw, tray.top, tray.left + (it + 1) * sw, tray.bottom) })
}

private data class BlocksDrag(val slot: Int, val pos: Offset)

/** Centre of the dragged piece: it floats above the finger so it stays visible. */
private fun dragCentre(l: BlocksLayout, shape: BlockShape, pos: Offset) =
    Offset(pos.x, pos.y - shape.h * l.cell / 2 - l.cell * 1.1f)

/** Board cell for the piece's top-left when its centre is at [centre], if it fits there. */
private fun snap(l: BlocksLayout, board: List<Int>, shape: BlockShape, centre: Offset): Pair<Int, Int>? {
    val gx = ((centre.x - shape.w * l.cell / 2 - l.board.left) / l.cell).roundToInt()
    val gy = ((centre.y - shape.h * l.cell / 2 - l.board.top) / l.cell).roundToInt()
    return if (BlocksRules.canPlace(board, shape, gx, gy)) gx to gy else null
}

/**
 * Progress for "이어서 하기": the board (blocks and stones), the tray, how many sets were dealt and the counters.
 * Later deals depend only on the puzzle seed, the board and the deal number, so play goes on exactly as before.
 */
internal object BlocksSave {
    fun encode(s: BlocksState): JSONObject = JSONObject()
        .put("board", JSONArray(s.board))
        .put("tray", JSONArray(s.tray))
        .put("deals", s.deals)
        .put("score", s.score)
        .put("combo", s.combo)
        .put("placed", s.placed)

    fun decode(o: JSONObject): BlocksState {
        val ba = o.getJSONArray("board")
        require(ba.length() == BOARD * BOARD)
        val board = (0 until ba.length()).map { ba.getInt(it) }
        val ta = o.getJSONArray("tray")
        require(ta.length() == 3)
        val tray = (0 until 3).map { ta.getInt(it) }
        require(tray.all { it == -1 || it in BlockShapes.all.indices })
        return BlocksState(board, tray, o.getInt("deals"), o.optInt("score"), o.optInt("combo"), o.optInt("placed"))
    }
}

@Composable
fun BlocksScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val params = remember { BlocksGen.parse(data) }
    val initial = remember { BlocksRules.initial(params) }
    val history = remember { History(cb.restore { BlocksSave.decode(it) } ?: initial) }
    val s = history.state
    AutoSave(cb.onSave, s) { BlocksSave.encode(it) }
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("mini_puzzle", Context.MODE_PRIVATE) }
    val bestKey = "best_blocks_${level.key}"
    var storedBest by remember { mutableIntStateOf(prefs.getInt(bestKey, 0)) }
    val best = maxOf(storedBest, s.score)
    var reached by remember { mutableStateOf(false) }
    val over = remember(s) { BlocksRules.gameOver(s) }
    var drag by remember { mutableStateOf<BlocksDrag?>(null) }
    var banner by remember { mutableStateOf<String?>(null) }
    var bannerKey by remember { mutableIntStateOf(0) }
    var fx by remember { mutableStateOf<List<Pair<Int, Int>>>(emptyList()) }
    var fxKey by remember { mutableIntStateOf(0) }
    val fxAnim = remember { Animatable(1f) }
    val canUndo = level == Level.EASY && history.canUndo

    LaunchedEffect(s.score) {
        if (s.score > storedBest) {
            storedBest = s.score
            prefs.edit().putInt(bestKey, s.score).apply()
        }
        if (!reached && s.score >= params.target) {
            reached = true
            cb.onWin()
            banner = "🎯 목표 달성!"
            bannerKey++
        }
    }
    LaunchedEffect(bannerKey) {
        if (banner != null) {
            delay(1400)
            banner = null
        }
    }
    LaunchedEffect(fxKey) {
        if (fxKey > 0) {
            fxAnim.snapTo(0f)
            fxAnim.animateTo(1f, tween(380))
        }
    }

    fun tryPlace(slot: Int, gx: Int, gy: Int) {
        val r = BlocksRules.place(params, history.state, slot, gx, gy) ?: return
        history.push(r.state)
        if (r.cleared.isNotEmpty()) {
            fx = r.cleared
            fxKey++
            banner = buildString {
                if (r.lines >= 2) append("${r.lines}줄! ")
                if (r.state.combo >= 2) append("콤보 x${r.state.combo}  ")
                append("+${r.gained}")
            }
            bannerKey++
        }
    }

    GameScaffold(
        title = "블록 줄 지우기",
        subtitle = "${level.label} · 점수 ${s.score} / 목표 ${params.target} · 최고 $best",
        onBack = cb.onBack,
        background = Color(0xFF1E2140),
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                val density = LocalDensity.current
                val wPx = constraints.maxWidth.toFloat()
                val hPx = constraints.maxHeight.toFloat()
                val padPx = with(density) { 12.dp.toPx() }
                val layout = remember(wPx, hPx) { computeLayout(wPx, hPx, padPx) }
                Canvas(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(layout) {
                            detectDragGestures(
                                onDragStart = start@{ pos ->
                                    val st = history.state
                                    if (BlocksRules.gameOver(st)) return@start
                                    val slot = layout.slots.indexOfFirst { it.contains(pos) }
                                    if (slot >= 0 && st.tray[slot] >= 0) drag = BlocksDrag(slot, pos)
                                },
                                onDragEnd = {
                                    val d = drag
                                    drag = null
                                    if (d != null) {
                                        val st = history.state
                                        val id = st.tray[d.slot]
                                        if (id >= 0) {
                                            val shape = BlockShapes.all[id]
                                            snap(layout, st.board, shape, dragCentre(layout, shape, d.pos))?.let { (gx, gy) -> tryPlace(d.slot, gx, gy) }
                                        }
                                    }
                                },
                                onDragCancel = { drag = null },
                            ) { change, amount ->
                                val d = drag ?: return@detectDragGestures
                                change.consume()
                                drag = d.copy(pos = d.pos + amount)
                            }
                        },
                ) {
                    val c = layout.cell
                    val bd = layout.board
                    val d = drag
                    val dragShape = d?.let { s.tray[it.slot] }?.takeIf { it >= 0 }?.let { BlockShapes.all[it] }

                    // where the dragged piece would land, and the lines it would clear
                    var ghost: List<Int> = emptyList()
                    var willClear: Set<Int> = emptySet()
                    if (d != null && dragShape != null) {
                        snap(layout, s.board, dragShape, dragCentre(layout, dragShape, d.pos))?.let { (gx, gy) ->
                            ghost = dragShape.cells.map { (cx, cy) -> (gy + cy) * BOARD + gx + cx }
                            willClear = BlocksRules.clearCells(BlocksRules.withShape(s.board, dragShape, gx, gy))
                        }
                    }

                    drawRoundRect(
                        Color(0xFF2A2F5C),
                        bd.topLeft - Offset(c * 0.12f, c * 0.12f),
                        Size(bd.width + c * 0.24f, bd.height + c * 0.24f),
                        CornerRadius(c * 0.3f),
                    )
                    for (i in 0 until BOARD * BOARD) {
                        val tl = Offset(bd.left + (i % BOARD) * c, bd.top + (i / BOARD) * c)
                        val v = s.board[i]
                        if (v == 0) {
                            drawRoundRect(Color(0xFF363C72), tl + Offset(c * 0.05f, c * 0.05f), Size(c * 0.9f, c * 0.9f), CornerRadius(c * 0.14f))
                        } else {
                            drawBlock(blockColor(v), tl, c)
                        }
                    }
                    if (dragShape != null) {
                        val col = blockColor(dragShape.family + 1)
                        for (i in ghost) drawBlock(col, Offset(bd.left + (i % BOARD) * c, bd.top + (i / BOARD) * c), c, 0.4f)
                        for (i in willClear) {
                            drawRoundRect(
                                Color.White,
                                Offset(bd.left + (i % BOARD) * c + c * 0.05f, bd.top + (i / BOARD) * c + c * 0.05f),
                                Size(c * 0.9f, c * 0.9f),
                                CornerRadius(c * 0.14f),
                                alpha = 0.28f,
                            )
                        }
                    }
                    // cleared blocks pop and fade
                    val p = fxAnim.value
                    if (p < 1f) {
                        for ((i, v) in fx) {
                            val sz = c * (1f + 0.35f * p)
                            val tl = Offset(bd.left + (i % BOARD) * c + (c - sz) / 2, bd.top + (i / BOARD) * c + (c - sz) / 2)
                            drawBlock(lerp(blockColor(v), Color.White, p * 0.6f), tl, sz, 1f - p)
                        }
                    }

                    // tray
                    drawRoundRect(Color(0x14FFFFFF), layout.tray.topLeft, layout.tray.size, CornerRadius(c * 0.35f))
                    val tc = layout.trayCell
                    for (slot in 0..2) {
                        val id = s.tray[slot]
                        if (id < 0 || d?.slot == slot) continue
                        val shape = BlockShapes.all[id]
                        val fits = BlocksRules.fitsAnywhere(s.board, shape)
                        val r = layout.slots[slot]
                        val o = Offset(r.center.x - shape.w * tc / 2, r.center.y - shape.h * tc / 2)
                        val col = if (fits) blockColor(shape.family + 1) else Color(0xFF5A5F80)
                        for ((cx, cy) in shape.cells) drawBlock(col, o + Offset(cx * tc, cy * tc), tc, if (fits) 1f else 0.7f)
                    }
                    // the piece being dragged, at full size above the finger
                    if (d != null && dragShape != null) {
                        val ctr = dragCentre(layout, dragShape, d.pos)
                        val o = Offset(ctr.x - dragShape.w * c / 2, ctr.y - dragShape.h * c / 2)
                        val col = blockColor(dragShape.family + 1)
                        for ((cx, cy) in dragShape.cells) drawBlock(col, o + Offset(cx * c, cy * c), c, 0.95f)
                    }
                }
                banner?.let {
                    Text(
                        it,
                        Modifier
                            .align(Alignment.TopCenter)
                            .padding(top = 6.dp)
                            .background(Color(0xCC12152E), RoundedCornerShape(14.dp))
                            .padding(horizontal = 14.dp, vertical = 6.dp),
                        color = Color(0xFFFFE066),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
            ActionBar {
                if (level == Level.EASY) SmallAction("되돌리기", enabled = canUndo) { history.undo() }
                SmallAction("새 게임") { cb.onNewGame() }
            }
        }
    }

    if (over && drag == null) {
        ResultDialog(
            title = if (reached) "🎉 게임 끝!" else "게임 오버",
            message = "더 놓을 곳이 없어요.\n점수 ${s.score}점 · 최고 ${best}점\n" +
                if (reached) "목표 ${params.target}점 달성!" else "목표 ${params.target}점까지 ${params.target - s.score}점 남았어요",
            confirmText = "다시 하기",
            onConfirm = cb.onNewGame,
            dismissText = if (canUndo) "되돌리기" else "나가기",
            onDismiss = if (canUndo) ({ history.undo() }) else cb.onBack,
        )
    }
}
