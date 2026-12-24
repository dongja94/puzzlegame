package com.minipuzzle.app.poly

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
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
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.sqrt
import kotlin.random.Random

// ---------------------------------------------------------------------------------------------
// Lattices
// ---------------------------------------------------------------------------------------------

/**
 * A lattice cell. Square grid: (a, b) = (x, y), c unused (0).
 * Triangle grid: (a, b, c) are the floors of the three directional coordinates of the triangle's
 * points; a + b + c is -1 for one orientation and -2 for the other.
 */
data class Cell(val a: Int, val b: Int, val c: Int = 0)

/** A point in lattice units (square side / triangle side = 1), y pointing down on screen. */
data class Pt(val x: Double, val y: Double)

val CellOrder: Comparator<Cell> = compareBy<Cell>({ it.a }, { it.b }, { it.c })

interface Lattice {
    /** Number of rotation steps in a full turn (4 for squares, 6 for triangles). */
    val turns: Int

    fun rot(c: Cell): Cell

    fun flip(c: Cell): Cell

    fun neighbors(c: Cell): List<Cell>

    fun polygon(c: Cell): List<Pt>

    /** The translation that maps [from] onto [to], or null when no lattice translation does. */
    fun shift(from: Cell, to: Cell): Cell?

    fun move(c: Cell, t: Cell): Cell = Cell(c.a + t.a, c.b + t.b, c.c + t.c)

    /** Translates a shape to a canonical position and sorts its cells. */
    fun normalize(cells: Collection<Cell>): List<Cell>

    fun center(c: Cell): Pt = polygon(c).let { p -> Pt(p.sumOf { it.x } / p.size, p.sumOf { it.y } / p.size) }
}

object SquareLattice : Lattice {
    override val turns = 4

    override fun rot(c: Cell) = Cell(-c.b, c.a)

    override fun flip(c: Cell) = Cell(-c.a, c.b)

    override fun neighbors(c: Cell) = listOf(Cell(c.a + 1, c.b), Cell(c.a - 1, c.b), Cell(c.a, c.b + 1), Cell(c.a, c.b - 1))

    override fun polygon(c: Cell) = listOf(
        Pt(c.a.toDouble(), c.b.toDouble()),
        Pt(c.a + 1.0, c.b.toDouble()),
        Pt(c.a + 1.0, c.b + 1.0),
        Pt(c.a.toDouble(), c.b + 1.0),
    )

    override fun shift(from: Cell, to: Cell): Cell? = Cell(to.a - from.a, to.b - from.b)

    override fun normalize(cells: Collection<Cell>): List<Cell> {
        val ma = cells.minOf { it.a }
        val mb = cells.minOf { it.b }
        return cells.map { Cell(it.a - ma, it.b - mb) }.sortedWith(CellOrder)
    }
}

/**
 * Triangular lattice. A point (x, y) has directional coordinates f1 = y/h, f2 = x - y/√3,
 * f3 = -x - y/√3 (h = √3/2, f1 + f2 + f3 = 0); a triangle is named by their floors.
 * Rotating the plane by 60° maps (f1, f2, f3) to (-f3, -f1, -f2), so cells map to
 * (-c-1, -a-1, -b-1) — which also swaps the two triangle orientations, as it must.
 * Mirroring x maps (a, b, c) to (a, c, b).
 */
object TriLattice : Lattice {
    private val H = sqrt(3.0) / 2

    override val turns = 6

    /** Triangles whose a+b+c is -1; their edges lie on the lower bounds of all three coordinates. */
    fun isUp(c: Cell) = c.a + c.b + c.c == -1

    override fun rot(c: Cell) = Cell(-c.c - 1, -c.a - 1, -c.b - 1)

    override fun flip(c: Cell) = Cell(c.a, c.c, c.b)

    override fun neighbors(c: Cell) = if (isUp(c)) {
        listOf(Cell(c.a - 1, c.b, c.c), Cell(c.a, c.b - 1, c.c), Cell(c.a, c.b, c.c - 1))
    } else {
        listOf(Cell(c.a + 1, c.b, c.c), Cell(c.a, c.b + 1, c.c), Cell(c.a, c.b, c.c + 1))
    }

    /** Lattice vertex with directional coordinates (f1, f2, f3), f1+f2+f3 = 0. */
    private fun vertex(f1: Int, f2: Int, f3: Int) = Pt((f2 - f3) / 2.0, f1 * H)

    override fun polygon(c: Cell) = if (isUp(c)) {
        listOf(vertex(c.a, c.b, c.c + 1), vertex(c.a, c.b + 1, c.c), vertex(c.a + 1, c.b, c.c))
    } else {
        listOf(vertex(c.a + 1, c.b + 1, c.c), vertex(c.a + 1, c.b, c.c + 1), vertex(c.a, c.b + 1, c.c + 1))
    }

    override fun shift(from: Cell, to: Cell): Cell? {
        val t = Cell(to.a - from.a, to.b - from.b, to.c - from.c)
        // only translations along the lattice keep a+b+c (and so the triangle's orientation)
        return if (t.a + t.b + t.c == 0) t else null
    }

    override fun normalize(cells: Collection<Cell>): List<Cell> {
        val ta = -cells.minOf { it.a }
        val tc = -cells.minOf { it.c }
        val tb = -ta - tc
        return cells.map { Cell(it.a + ta, it.b + tb, it.c + tc) }.sortedWith(CellOrder)
    }
}

// ---------------------------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------------------------

class PolyPuzzle(
    val lattice: Lattice,
    val label: String,
    val board: List<Cell>,
    /** Pieces as shown in the tray (normalized, in a random orientation). */
    val pieces: List<List<Cell>>,
    /** The generator's own solution: board cells of each piece (other solutions may exist). */
    val solution: List<List<Cell>>,
)

/** [shapes]: each piece's current orientation (normalized); [placed]: board cells of placed pieces. */
data class PolyState(
    val shapes: List<List<Cell>>,
    val placed: Map<Int, List<Cell>>,
    val moves: Int = 0,
    val hints: Int = 0,
)

object PolyRules {
    fun rotate(lat: Lattice, shape: List<Cell>) = lat.normalize(shape.map(lat::rot))

    fun flip(lat: Lattice, shape: List<Cell>) = lat.normalize(shape.map(lat::flip))

    /** Every distinct orientation (rotations and mirror images) of [shape], normalized. */
    fun orientations(lat: Lattice, shape: List<Cell>): List<List<Cell>> {
        val out = LinkedHashSet<List<Cell>>()
        var s = lat.normalize(shape)
        repeat(2) {
            repeat(lat.turns) {
                out += s
                s = rotate(lat, s)
            }
            s = flip(lat, s)
        }
        return out.toList()
    }

    /** Same key for shapes that are equal up to rotation, mirroring and translation. */
    fun freeKey(lat: Lattice, shape: List<Cell>): String =
        orientations(lat, shape).minOf { o -> o.joinToString(";") { "${it.a},${it.b},${it.c}" } }

    fun center(lat: Lattice, cells: Collection<Cell>): Pt {
        val cs = cells.map(lat::center)
        return Pt(cs.sumOf { it.x } / cs.size, cs.sumOf { it.y } / cs.size)
    }

    /** All translations of [shape] that lie on the board without covering [occupied] cells. */
    fun placements(lat: Lattice, shape: List<Cell>, board: Set<Cell>, occupied: Set<Cell>): List<List<Cell>> {
        val first = shape[0]
        return board.mapNotNull { b ->
            val t = lat.shift(first, b) ?: return@mapNotNull null
            val cells = shape.map { lat.move(it, t) }
            if (cells.all { it in board && it !in occupied }) cells else null
        }
    }

    fun connected(lat: Lattice, cells: Collection<Cell>): Boolean {
        if (cells.isEmpty()) return false
        val set = cells.toSet()
        val seen = HashSet<Cell>()
        val stack = ArrayDeque(listOf(cells.first()))
        while (stack.isNotEmpty()) {
            val c = stack.removeLast()
            if (!seen.add(c)) continue
            for (n in lat.neighbors(c)) if (n in set && n !in seen) stack.addLast(n)
        }
        return seen.size == set.size
    }

    /** Placements never overlap, so the board is full exactly when the placed cell count matches. */
    fun solved(p: PolyPuzzle, s: PolyState) = s.placed.values.sumOf { it.size } == p.board.size
}

// ---------------------------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------------------------

object PolyGen : LocalGenerator {
    override val rules =
        "아래 조각들을 끌어다 판 위에 놓으세요. 조각을 누르면 돌아가고, '뒤집기'로 뒤집을 수 있어요. " +
            "빈틈도 겹침도 없이 판을 꼭 맞게 채우면 성공! 사각형 판은 네모 칸 조각으로, 삼각형 판은 세모 칸 조각으로 채워요."

    override fun levelInfo(level: Level) = when (level) {
        Level.EASY -> "4×5 사각형 판 · 조각 4~5개"
        Level.MEDIUM -> "5×6 사각형 판 또는 한 변 5 삼각형 판 · 조각 6~7개"
        Level.HARD -> "6×7·7×7 사각형 판 또는 한 변 7 삼각형 판 · 조각 9~11개"
    }

    private class Spec(val tri: Boolean, val w: Int, val h: Int, val minS: Int, val maxS: Int, val minK: Int, val maxK: Int)

    private fun spec(level: Level, rnd: Random): Spec = when (level) {
        Level.EASY -> Spec(false, 4, 5, 4, 5, 4, 5)
        Level.MEDIUM -> if (rnd.nextBoolean()) Spec(false, 5, 6, 4, 5, 6, 7) else Spec(true, 5, 5, 3, 5, 6, 7)
        Level.HARD -> when (rnd.nextInt(4)) {
            0 -> Spec(false, 6, 7, 4, 5, 9, 10)
            1 -> Spec(false, 7, 7, 4, 5, 10, 11)
            else -> Spec(true, 7, 7, 4, 6, 9, 11)
        }
    }

    /** Square: w×h rectangle. Triangle: big triangle of side w (w² small triangles), apex up. */
    fun boardCells(tri: Boolean, w: Int, h: Int): List<Cell> {
        if (!tri) return (0 until h).flatMap { y -> (0 until w).map { x -> Cell(x, y) } }
        // region f1 < 0, f3 < 0, f2 < n, bounded by lattice lines
        val n = w
        val out = mutableListOf<Cell>()
        for (a in -n..-1) for (c in -n..-1) for (sum in listOf(-1, -2)) {
            val b = sum - a - c
            if (b <= n - 1) out += Cell(a, b, c)
        }
        return out.sortedWith(compareBy<Cell>({ it.a }, { TriLattice.center(it).x }))
    }

    override fun generate(level: Level, rnd: Random): JSONObject {
        val sp = spec(level, rnd)
        val lat: Lattice = if (sp.tri) TriLattice else SquareLattice
        val board = boardCells(sp.tri, sp.w, sp.h)
        var best: List<List<Cell>>? = null
        var bestScore = Int.MAX_VALUE
        var attempts = 0
        while (attempts < 1500 && bestScore > 0) {
            attempts++
            val parts = partition(lat, board, sp.minS, sp.maxS, rnd) ?: continue
            if (parts.size !in sp.minK..sp.maxK) continue
            val sc = score(lat, parts)
            if (sc < bestScore) {
                best = parts
                bestScore = sc
            }
        }
        var guard = 0
        while (best == null && guard++ < 100_000) best = partition(lat, board, sp.minS, sp.maxS, rnd)
        val chosen = best ?: error("could not partition the board")

        val solution = chosen.shuffled(rnd).map { it.sortedWith(CellOrder) }
        val pieces = solution.map { cells ->
            val all = PolyRules.orientations(lat, cells)
            // show the piece turned differently from how it sits in the solution, when it can be
            val other = all.filter { it != lat.normalize(cells) }.ifEmpty { all }
            other[rnd.nextInt(other.size)]
        }
        return JSONObject()
            .put("grid", if (sp.tri) "tri" else "square")
            .put("w", sp.w)
            .put("h", sp.h)
            .put("board", cellsJson(board))
            .put("pieces", JSONArray().also { a -> pieces.forEach { a.put(cellsJson(it)) } })
            .put("solution", JSONArray().also { a -> solution.forEach { a.put(cellsJson(it)) } })
    }

    fun parse(data: JSONObject): PolyPuzzle {
        val tri = data.getString("grid") == "tri"
        val w = data.getInt("w")
        val h = data.getInt("h")
        fun list(key: String) = data.getJSONArray(key).let { a -> (0 until a.length()).map { cellsOf(a.getJSONArray(it)) } }
        return PolyPuzzle(
            lattice = if (tri) TriLattice else SquareLattice,
            label = if (tri) "한 변 $w 삼각형" else "$w×$h 사각형",
            board = cellsOf(data.getJSONArray("board")),
            pieces = list("pieces"),
            solution = list("solution"),
        )
    }

    /**
     * Random partition of the board into connected pieces of [minS]..[maxS] cells: grow each piece from
     * the free cell with the fewest free neighbours (corners and pockets first), preferring to absorb
     * cells that would otherwise be cut off. A piece that cannot reach [minS] merges into a neighbour
     * if that stays within [maxS]; otherwise the attempt fails (null).
     */
    private fun partition(lat: Lattice, board: List<Cell>, minS: Int, maxS: Int, rnd: Random): List<List<Cell>>? {
        val free = LinkedHashSet(board)
        val owner = HashMap<Cell, Int>()
        val pieces = mutableListOf<MutableList<Cell>>()
        fun freeNb(c: Cell) = lat.neighbors(c).count { it in free }
        while (free.isNotEmpty()) {
            val minNb = free.minOf { freeNb(it) }
            val seeds = free.filter { freeNb(it) == minNb }
            val seed = seeds[rnd.nextInt(seeds.size)]
            val target = rnd.nextInt(minS, maxS + 1)
            val piece = mutableListOf(seed)
            free.remove(seed)
            while (piece.size < target) {
                val frontier = piece.flatMap { lat.neighbors(it) }.filter { it in free }.distinct()
                if (frontier.isEmpty()) break
                val next = if (rnd.nextInt(10) < 7) {
                    val m = frontier.minOf { freeNb(it) }
                    frontier.filter { freeNb(it) == m }.let { it[rnd.nextInt(it.size)] }
                } else {
                    frontier[rnd.nextInt(frontier.size)]
                }
                piece += next
                free.remove(next)
            }
            if (piece.size < minS) {
                val hosts = piece.flatMap { lat.neighbors(it) }.mapNotNull { owner[it] }.distinct()
                    .filter { pieces[it].size + piece.size <= maxS }
                if (hosts.isEmpty()) return null
                val o = hosts[rnd.nextInt(hosts.size)]
                pieces[o].addAll(piece)
                piece.forEach { owner[it] = o }
                continue
            }
            piece.forEach { owner[it] = pieces.size }
            pieces += piece
        }
        return pieces
    }

    /** 0 is ideal: few repeated shapes, at most one straight bar, enough variety. */
    private fun score(lat: Lattice, parts: List<List<Cell>>): Int {
        val counts = parts.groupingBy { PolyRules.freeKey(lat, it) }.eachCount()
        var sc = counts.values.sumOf { maxOf(0, it - 2) * 3 }
        if (lat === SquareLattice) {
            val bars = parts.count { p -> p.all { it.a == p[0].a } || p.all { it.b == p[0].b } }
            sc += maxOf(0, bars - 1) * 2
        }
        if (counts.size * 2 < parts.size + 1) sc += 2
        return sc
    }

    private fun cellsJson(cells: List<Cell>) = JSONArray().also { a ->
        cells.forEach {
            a.put(it.a)
            a.put(it.b)
            a.put(it.c)
        }
    }

    private fun cellsOf(a: JSONArray) = (0 until a.length() / 3).map { Cell(a.getInt(3 * it), a.getInt(3 * it + 1), a.getInt(3 * it + 2)) }
}

// ---------------------------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------------------------

private val PieceColors = listOf(
    Color(0xFFE57373), Color(0xFF64B5F6), Color(0xFF81C784), Color(0xFFFFB74D),
    Color(0xFFBA68C8), Color(0xFF4DD0E1), Color(0xFFF06292), Color(0xFFAED581),
    Color(0xFFFFD54F), Color(0xFF9575CD), Color(0xFF4DB6AC), Color(0xFFFF8A65),
)

private data class PolyDrag(val piece: Int, val pos: Offset, val grab: Offset)

/** Board transform (lattice units → px) and the tray slots, one fixed slot per piece. */
private class PolyLayout(val scale: Float, val origin: Offset, val tray: Rect, val slots: List<Rect>)

private fun Pt.toPx(scale: Float, origin: Offset) = Offset(origin.x + x.toFloat() * scale, origin.y + y.toFloat() * scale)

private fun dist(p: Pt, q: Pt) = hypot(p.x - q.x, p.y - q.y)

/** minX, minY, maxX, maxY of the cells' polygons in lattice units. */
private fun bbox(lat: Lattice, cells: Collection<Cell>): FloatArray {
    val pts = cells.flatMap(lat::polygon)
    return floatArrayOf(
        pts.minOf { it.x }.toFloat(), pts.minOf { it.y }.toFloat(),
        pts.maxOf { it.x }.toFloat(), pts.maxOf { it.y }.toFloat(),
    )
}

private fun computeLayout(p: PolyPuzzle, w: Float, h: Float, pad: Float): PolyLayout {
    val wide = w > h * 1.1f
    val split = 0.56f
    val boardArea = if (wide) Rect(0f, 0f, w * split, h) else Rect(0f, 0f, w, h * split)
    val trayArea = if (wide) Rect(w * split, 0f, w, h) else Rect(0f, h * split, w, h)
    val bb = bbox(p.lattice, p.board)
    val bw = bb[2] - bb[0]
    val bh = bb[3] - bb[1]
    val scale = minOf((boardArea.width - 2 * pad) / bw, (boardArea.height - 2 * pad) / bh).coerceAtLeast(1f)
    val origin = Offset(boardArea.center.x - (bb[0] + bw / 2) * scale, boardArea.center.y - (bb[1] + bh / 2) * scale)
    val tray = trayArea.deflate(pad / 2)
    val n = p.pieces.size
    var cols = 1
    var bestSize = -1f
    for (c in 1..n) {
        val rows = (n + c - 1) / c
        val sz = minOf(tray.width / c, tray.height / rows)
        if (sz > bestSize) {
            bestSize = sz
            cols = c
        }
    }
    val rows = (n + cols - 1) / cols
    val cw = tray.width / cols
    val rh = tray.height / rows
    val slots = (0 until n).map { i ->
        val c = i % cols
        val r = i / cols
        Rect(tray.left + c * cw, tray.top + r * rh, tray.left + (c + 1) * cw, tray.top + (r + 1) * rh)
    }
    return PolyLayout(scale, origin, tray, slots)
}

/** Scale and origin that fit [shape] inside a tray [slot]; never larger than on the board. */
private fun slotTransform(lat: Lattice, shape: List<Cell>, slot: Rect, boardScale: Float): Pair<Float, Offset> {
    val bb = bbox(lat, shape)
    val pw = bb[2] - bb[0]
    val ph = bb[3] - bb[1]
    val s = minOf(boardScale * 0.8f, slot.width * 0.84f / pw, slot.height * 0.84f / ph)
    return s to Offset(slot.center.x - (bb[0] + pw / 2) * s, slot.center.y - (bb[1] + ph / 2) * s)
}

private fun insidePolygon(poly: List<Offset>, p: Offset): Boolean {
    var pos = false
    var neg = false
    for (k in poly.indices) {
        val a = poly[k]
        val b = poly[(k + 1) % poly.size]
        val cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        if (cross > 0) pos = true
        if (cross < 0) neg = true
    }
    return !(pos && neg)
}

private fun Color.darken(f: Float) = Color(red * f, green * f, blue * f, alpha)

private fun cellPath(lat: Lattice, c: Cell, scale: Float, origin: Offset): Path {
    val path = Path()
    lat.polygon(c).forEachIndexed { k, p ->
        val o = p.toPx(scale, origin)
        if (k == 0) path.moveTo(o.x, o.y) else path.lineTo(o.x, o.y)
    }
    path.close()
    return path
}

private fun near(p: Pt, q: Pt) = abs(p.x - q.x) < 1e-6 && abs(p.y - q.y) < 1e-6

/** Fills a piece and outlines only its outer edges, so it reads as one block. */
private fun DrawScope.drawPiece(lat: Lattice, cells: List<Cell>, scale: Float, origin: Offset, color: Color, highlight: Boolean) {
    val set = cells.toSet()
    for (c in cells) {
        val path = cellPath(lat, c, scale, origin)
        drawPath(path, color)
        drawPath(path, color.darken(0.88f), style = Stroke(maxOf(1f, scale * 0.02f)))
    }
    val edgeColor = if (highlight) Color(0xFF1E3A5F) else color.darken(0.6f)
    val edgeW = maxOf(2f, scale * if (highlight) 0.09f else 0.05f)
    for (c in cells) {
        val poly = lat.polygon(c)
        for (k in poly.indices) {
            val v1 = poly[k]
            val v2 = poly[(k + 1) % poly.size]
            val inner = lat.neighbors(c).any { n ->
                n in set && lat.polygon(n).let { q -> q.any { near(it, v1) } && q.any { near(it, v2) } }
            }
            if (!inner) drawLine(edgeColor, v1.toPx(scale, origin), v2.toPx(scale, origin), edgeW)
        }
    }
}

/** Progress for "이어서 하기": each piece's orientation, the board cells of placed pieces and the counters. */
internal object PolySave {
    private fun cells(cs: List<Cell>) = JSONArray(cs.map { JSONArray(listOf(it.a, it.b, it.c)) })

    private fun cells(a: JSONArray) = (0 until a.length()).map { i ->
        val c = a.getJSONArray(i)
        Cell(c.getInt(0), c.getInt(1), c.getInt(2))
    }

    fun encode(s: PolyState): JSONObject = JSONObject()
        .put("shapes", JSONArray(s.shapes.map { cells(it) }))
        .put("placed", JSONObject().also { o -> for ((i, cs) in s.placed) o.put(i.toString(), cells(cs)) })
        .put("moves", s.moves)
        .put("hints", s.hints)

    fun decode(o: JSONObject, puzzle: PolyPuzzle): PolyState {
        val sa = o.getJSONArray("shapes")
        require(sa.length() == puzzle.pieces.size)
        val shapes = (0 until sa.length()).map { cells(sa.getJSONArray(it)) }
        require(shapes.indices.all { shapes[it].size == puzzle.pieces[it].size })
        val po = o.getJSONObject("placed")
        val board = puzzle.board.toSet()
        val placed = po.keys().asSequence().associate { k -> k.toInt() to cells(po.getJSONArray(k)) }
        require(placed.all { (i, cs) -> i in shapes.indices && cs.size == shapes[i].size && cs.all { it in board } })
        return PolyState(shapes, placed, o.optInt("moves"), o.optInt("hints"))
    }
}

@Composable
fun PolyScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val puzzle = remember { PolyGen.parse(data) }
    val lat = puzzle.lattice
    val boardSet = remember { puzzle.board.toSet() }
    val initial = remember { PolyState(puzzle.pieces, emptyMap()) }
    val history = remember { History(cb.restore { PolySave.decode(it, puzzle) } ?: initial) }
    val s = history.state
    AutoSave(cb.onSave, s) { PolySave.encode(it) }
    val n = puzzle.pieces.size
    val solved = PolyRules.solved(puzzle, s)
    var reported by remember { mutableStateOf(false) }
    var selected by remember { mutableIntStateOf(-1) }
    var drag by remember { mutableStateOf<PolyDrag?>(null) }

    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    fun occupiedExcept(st: PolyState, i: Int) = st.placed.filterKeys { it != i }.values.flatten().toSet()

    /** The free spot for [shape] whose centre is closest to [target] (lattice units), if within [maxDist]. */
    fun nearestPlacement(st: PolyState, i: Int, shape: List<Cell>, target: Pt, maxDist: Double): List<Cell>? {
        val cand = PolyRules.placements(lat, shape, boardSet, occupiedExcept(st, i))
        val best = cand.minByOrNull { dist(PolyRules.center(lat, it), target) } ?: return null
        return if (dist(PolyRules.center(lat, best), target) <= maxDist) best else null
    }

    /** Rotates/flips piece [i]; a piece on the board stays there if the new shape fits nearby. */
    fun transform(i: Int, op: (List<Cell>) -> List<Cell>) {
        val cur = history.state
        if (PolyRules.solved(puzzle, cur) || i !in cur.shapes.indices) return
        val shape = op(cur.shapes[i])
        val placed = cur.placed.toMutableMap()
        val old = placed.remove(i)
        if (old != null) nearestPlacement(cur, i, shape, PolyRules.center(lat, old), 1.6)?.let { placed[i] = it }
        history.push(cur.copy(shapes = cur.shapes.toMutableList().also { it[i] = shape }, placed = placed))
    }

    /** Puts one piece where the generator's solution has it, clearing anything in the way. */
    fun hint() {
        val cur = history.state
        if (PolyRules.solved(puzzle, cur)) return
        val i = puzzle.solution.indices.firstOrNull { cur.placed[it]?.toSet() != puzzle.solution[it].toSet() } ?: return
        val sol = puzzle.solution[i]
        val solSet = sol.toSet()
        val placed = cur.placed.filter { (k, v) -> k != i && v.none { it in solSet } }.toMutableMap()
        placed[i] = sol
        history.push(
            cur.copy(
                shapes = cur.shapes.toMutableList().also { it[i] = lat.normalize(sol) },
                placed = placed,
                hints = cur.hints + 1,
            ),
        )
        selected = i
    }

    fun pieceAt(st: PolyState, layout: PolyLayout, pos: Offset): Int? {
        for ((i, cells) in st.placed) {
            for (c in cells) {
                if (insidePolygon(lat.polygon(c).map { it.toPx(layout.scale, layout.origin) }, pos)) return i
            }
        }
        for (i in st.shapes.indices) if (i !in st.placed && layout.slots[i].contains(pos)) return i
        return null
    }

    fun toUnit(layout: PolyLayout, p: Offset) =
        Pt(((p.x - layout.origin.x) / layout.scale).toDouble(), ((p.y - layout.origin.y) / layout.scale).toDouble())

    fun drop(d: PolyDrag, layout: PolyLayout) {
        val st = history.state
        val spot = nearestPlacement(st, d.piece, st.shapes[d.piece], toUnit(layout, d.pos + d.grab), 0.9)
        val placed = st.placed.toMutableMap()
        placed.remove(d.piece)
        if (spot != null) placed[d.piece] = spot
        if (placed != st.placed) history.push(st.copy(placed = placed, moves = st.moves + if (spot != null) 1 else 0))
    }

    GameScaffold(
        title = "조각 채우기",
        subtitle = "${level.label} · ${puzzle.label} · 조각 ${s.placed.size}/$n",
        onBack = cb.onBack,
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    "조각을 끌어 판에 놓고, 누르면 돌아가요",
                    Modifier.weight(1f),
                    fontSize = 13.sp,
                    lineHeight = 16.sp,
                    color = Color.DarkGray,
                )
                val canEdit = selected in 0 until n && !solved
                SmallAction("회전", enabled = canEdit) { transform(selected) { PolyRules.rotate(lat, it) } }
                SmallAction("뒤집기", enabled = canEdit) { transform(selected) { PolyRules.flip(lat, it) } }
            }
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                val density = LocalDensity.current
                val wPx = constraints.maxWidth.toFloat()
                val hPx = constraints.maxHeight.toFloat()
                val padPx = with(density) { 12.dp.toPx() }
                val layout = remember(wPx, hPx) { computeLayout(puzzle, wPx, hPx, padPx) }
                Canvas(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(layout) {
                            detectTapGestures { pos ->
                                val st = history.state
                                if (!PolyRules.solved(puzzle, st)) {
                                    pieceAt(st, layout, pos)?.let { i ->
                                        selected = i
                                        transform(i) { PolyRules.rotate(lat, it) }
                                    }
                                }
                            }
                        }
                        .pointerInput(layout) {
                            detectDragGestures(
                                onDragStart = start@{ pos ->
                                    val st = history.state
                                    if (PolyRules.solved(puzzle, st)) return@start
                                    val i = pieceAt(st, layout, pos) ?: return@start
                                    selected = i
                                    // a piece on the board keeps its grip; one from the tray floats just above the finger
                                    val grab = st.placed[i]?.let { PolyRules.center(lat, it).toPx(layout.scale, layout.origin) - pos }
                                        ?: Offset(0f, -layout.scale * 1.2f)
                                    drag = PolyDrag(i, pos, grab)
                                },
                                onDragEnd = {
                                    val d = drag
                                    drag = null
                                    if (d != null) drop(d, layout)
                                },
                                onDragCancel = { drag = null },
                            ) { change, amount ->
                                val d = drag ?: return@detectDragGestures
                                change.consume()
                                drag = d.copy(pos = d.pos + amount)
                            }
                        },
                ) {
                    val d = drag
                    drawRoundRect(Color(0x12000000), layout.tray.topLeft, layout.tray.size, CornerRadius(16.dp.toPx()))
                    // empty board
                    for (c in puzzle.board) {
                        val path = cellPath(lat, c, layout.scale, layout.origin)
                        drawPath(path, Color(0xFFE9E3D5))
                        drawPath(path, Color(0xFFCFC5B0), style = Stroke(maxOf(1f, layout.scale * 0.025f)))
                    }
                    // pieces on the board
                    for ((i, cells) in s.placed) {
                        if (d?.piece == i) continue
                        drawPiece(lat, cells, layout.scale, layout.origin, PieceColors[i % PieceColors.size], i == selected && !solved)
                    }
                    // pieces in the tray
                    for (i in s.shapes.indices) {
                        if (i in s.placed || d?.piece == i) continue
                        val (ps, po) = slotTransform(lat, s.shapes[i], layout.slots[i], layout.scale)
                        drawPiece(lat, s.shapes[i], ps, po, PieceColors[i % PieceColors.size], i == selected)
                    }
                    // dragged piece, with a shadow where it would snap
                    if (d != null) {
                        val shape = s.shapes[d.piece]
                        val color = PieceColors[d.piece % PieceColors.size]
                        val target = d.pos + d.grab
                        nearestPlacement(s, d.piece, shape, toUnit(layout, target), 0.9)?.let { spot ->
                            for (c in spot) drawPath(cellPath(lat, c, layout.scale, layout.origin), color.copy(alpha = 0.35f))
                        }
                        val ctr = PolyRules.center(lat, shape)
                        val origin = Offset(target.x - ctr.x.toFloat() * layout.scale, target.y - ctr.y.toFloat() * layout.scale)
                        drawPiece(lat, shape, layout.scale, origin, color.copy(alpha = 0.9f), true)
                    }
                }
            }
            ActionBar {
                SmallAction("되돌리기", enabled = history.canUndo && !solved) { history.undo() }
                SmallAction("처음부터", enabled = history.canUndo && !solved) {
                    history.reset(initial)
                    selected = -1
                }
                SmallAction("힌트", enabled = !solved) { hint() }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = "🎉 완성!",
            message = "조각 ${n}개로 판을 빈틈없이 채웠어요." + if (s.hints > 0) "\n힌트 ${s.hints}회" else "",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}
