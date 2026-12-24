package com.minipuzzle.app.tangram

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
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
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import kotlin.random.Random

// ---------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------

data class Pt(val x: Double, val y: Double) {
    operator fun plus(o: Pt) = Pt(x + o.x, y + o.y)
    operator fun minus(o: Pt) = Pt(x - o.x, y - o.y)
    fun dist(o: Pt) = hypot(x - o.x, y - o.y)
}

/**
 * The seven classic pieces, in "world units" where the whole set makes a 4×4 square (total area 16).
 * Local shapes: large triangle legs 2√2 (hypotenuse 4), medium legs 2, small legs √2 (hypotenuse 2),
 * square side √2 (drawn as a diamond), parallelogram sides 2 and √2.
 */
enum class PieceKind(val label: String, val local: List<Pt>, val area: Double) {
    L("큰 삼각형", listOf(Pt(0.0, 0.0), Pt(4.0, 0.0), Pt(2.0, 2.0)), 4.0),
    M("중간 삼각형", listOf(Pt(0.0, 0.0), Pt(2.0, 0.0), Pt(0.0, 2.0)), 2.0),
    S("작은 삼각형", listOf(Pt(0.0, 0.0), Pt(2.0, 0.0), Pt(1.0, 1.0)), 1.0),
    Q("정사각형", listOf(Pt(0.0, 0.0), Pt(1.0, 1.0), Pt(0.0, 2.0), Pt(-1.0, 1.0)), 2.0),
    P("평행사변형", listOf(Pt(0.0, 0.0), Pt(2.0, 0.0), Pt(3.0, 1.0), Pt(1.0, 1.0)), 2.0),
    ;

    /** Vertex average; for these convex shapes it is also the centre of mass. */
    val center: Pt = Pt(local.sumOf { it.x } / local.size, local.sumOf { it.y } / local.size)
}

/**
 * Where a piece lies: rotated by [rot]×45° (clockwise on screen, y points down), mirrored first
 * when [flip], with its centre at ([x], [y]).
 */
data class Placement(val rot: Int, val flip: Boolean, val x: Double, val y: Double)

/** A puzzle: the target made of the seven solution pieces (world coordinates inside the target zone). */
class TangramPuzzle(
    val name: String,
    val guide: Boolean,
    val solution: List<Pair<PieceKind, List<Pt>>>,
    /** Starting rotation and flip of each piece in the tray (index = piece id, see [TangramRules.PIECES]). */
    val startRot: List<Int>,
    val startFlip: List<Boolean>,
)

data class TangramState(
    val placements: List<Placement>,
    /** Drawing order, last on top. */
    val order: List<Int>,
    val moves: Int = 0,
    /** Layout the tray positions were computed for. */
    val wide: Boolean = false,
)

object TangramRules {
    /** The target zone is the square [0, ZONE]² of the world; the tray sits below it or to its right. */
    const val ZONE = 10.0
    private const val TRAY_PORTRAIT = 7.3
    private const val TRAY_WIDE = 9.8
    const val SNAP = 0.6

    /** Piece ids 0..6. */
    val PIECES = listOf(PieceKind.L, PieceKind.L, PieceKind.M, PieceKind.S, PieceKind.S, PieceKind.Q, PieceKind.P)

    private val H = sqrt(0.5)
    private val COS = doubleArrayOf(1.0, H, 0.0, -H, -1.0, -H, 0.0, H)
    private val SIN = doubleArrayOf(0.0, H, 1.0, H, 0.0, -H, -1.0, -H)

    fun worldSize(wide: Boolean): Pair<Double, Double> =
        if (wide) (ZONE + TRAY_WIDE) to ZONE else ZONE to (ZONE + TRAY_PORTRAIT)

    fun polygon(kind: PieceKind, p: Placement): List<Pt> {
        val r = ((p.rot % 8) + 8) % 8
        return kind.local.map { v ->
            var dx = v.x - kind.center.x
            val dy = v.y - kind.center.y
            if (p.flip) dx = -dx
            Pt(p.x + dx * COS[r] - dy * SIN[r], p.y + dx * SIN[r] + dy * COS[r])
        }
    }

    fun piecePolygons(s: TangramState): List<List<Pt>> = s.placements.mapIndexed { i, p -> polygon(PIECES[i], p) }

    fun centroid(poly: List<Pt>) = Pt(poly.sumOf { it.x } / poly.size, poly.sumOf { it.y } / poly.size)

    fun area(poly: List<Pt>): Double {
        var a = 0.0
        for (i in poly.indices) {
            val p = poly[i]
            val q = poly[(i + 1) % poly.size]
            a += p.x * q.y - q.x * p.y
        }
        return abs(a) / 2
    }

    fun inside(poly: List<Pt>, x: Double, y: Double): Boolean {
        var c = false
        var j = poly.size - 1
        for (i in poly.indices) {
            val a = poly[i]
            val b = poly[j]
            if ((a.y > y) != (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c
            j = i
        }
        return c
    }

    /** The placement that puts [kind] exactly on [poly], or null if it is not that piece. */
    fun matchPlacement(kind: PieceKind, poly: List<Pt>, eps: Double = 1e-6): Placement? {
        if (poly.size != kind.local.size) return null
        val c = centroid(poly)
        for (flip in listOf(false, true)) for (rot in 0 until 8) {
            val cand = polygon(kind, Placement(rot, flip, c.x, c.y))
            if (cand.all { v -> poly.any { it.dist(v) < eps } }) return Placement(rot, flip, c.x, c.y)
        }
        return null
    }

    /** Solution vertices that lie on the outline of the target (used as snap points). */
    fun outlineVertices(puzzle: TangramPuzzle): List<Pt> {
        val polys = puzzle.solution.map { it.second }
        val out = ArrayList<Pt>()
        for (poly in polys) for (v in poly) {
            if (out.any { it.dist(v) < 1e-6 }) continue
            val boundary = (0 until 16).any { k ->
                val a = k * Math.PI / 8 + 0.1
                val x = v.x + 0.03 * kotlin.math.cos(a)
                val y = v.y + 0.03 * kotlin.math.sin(a)
                polys.none { inside(it, x, y) }
            }
            if (boundary) out += v
        }
        return out
    }

    /**
     * Moves piece [id] so that its vertex closest to a snap point (target outline vertex or a vertex of
     * another piece) lands exactly on it, when that distance is below [SNAP].
     */
    fun snap(puzzle: TangramPuzzle, outline: List<Pt>, s: TangramState, id: Int): TangramState {
        val mine = polygon(PIECES[id], s.placements[id])
        val anchors = ArrayList(outline)
        s.placements.forEachIndexed { j, p -> if (j != id) anchors += polygon(PIECES[j], p) }
        var best = SNAP
        var shift: Pt? = null
        for (v in mine) for (a in anchors) {
            val d = v.dist(a)
            if (d < best) {
                best = d
                shift = a - v
            }
        }
        val sh = shift ?: return s
        val p = s.placements[id]
        return s.copy(placements = s.placements.toMutableList().also { it[id] = p.copy(x = p.x + sh.x, y = p.y + sh.y) })
    }

    /**
     * Solved when at least 98% of the target is covered. The pieces' total area equals the target's,
     * so this also means almost nothing sticks out or overlaps.
     */
    fun coverage(puzzle: TangramPuzzle, s: TangramState): Double {
        val target = puzzle.solution.map { it.second }
        val pieces = piecePolygons(s)
        val minX = target.minOf { p -> p.minOf { it.x } }
        val maxX = target.maxOf { p -> p.maxOf { it.x } }
        val minY = target.minOf { p -> p.minOf { it.y } }
        val maxY = target.maxOf { p -> p.maxOf { it.y } }
        val step = 0.08
        var total = 0
        var covered = 0
        var x = minX + 0.0137
        while (x < maxX) {
            var y = minY + 0.0291
            while (y < maxY) {
                if (target.any { inside(it, x, y) }) {
                    total++
                    if (pieces.any { inside(it, x, y) }) covered++
                }
                y += step
            }
            x += step
        }
        return if (total == 0) 0.0 else covered.toDouble() / total
    }

    fun isSolved(puzzle: TangramPuzzle, s: TangramState) = coverage(puzzle, s) >= 0.98

    private fun inZone(p: Placement) = p.x in 0.0..ZONE && p.y in 0.0..ZONE

    /** Tray positions: rows (L L) (M Q S S) (P), centred in the tray area of the layout. */
    fun trayPlacements(puzzle: TangramPuzzle, wide: Boolean): List<Placement> {
        val rows = listOf(listOf(0, 1), listOf(2, 5, 3, 4), listOf(6))
        val gap = 0.45
        val (w, h) = worldSize(wide)
        val trayX0 = if (wide) ZONE + 0.2 else 0.0
        val trayW = if (wide) w - ZONE - 0.2 else w
        val result = arrayOfNulls<Placement>(7)
        data class Box(val id: Int, val minX: Double, val minY: Double, val w: Double, val h: Double)
        val boxes = rows.map { row ->
            row.map { id ->
                val poly = polygon(PIECES[id], Placement(puzzle.startRot[id], puzzle.startFlip[id], 0.0, 0.0))
                val mx = poly.minOf { it.x }
                val my = poly.minOf { it.y }
                Box(id, mx, my, poly.maxOf { it.x } - mx, poly.maxOf { it.y } - my)
            }
        }
        val totalH = boxes.sumOf { r -> r.maxOf { it.h } } + gap * (rows.size - 1)
        var y = if (wide) (h - totalH) / 2 else ZONE + 0.4 + max(0.0, (h - ZONE - 0.4 - totalH) / 2)
        for (r in boxes) {
            val rowW = r.sumOf { it.w } + gap * (r.size - 1)
            val rowH = r.maxOf { it.h }
            var x = trayX0 + (trayW - rowW) / 2
            for (b in r) {
                result[b.id] = Placement(
                    puzzle.startRot[b.id], puzzle.startFlip[b.id],
                    x - b.minX, y + (rowH - b.h) / 2 - b.minY,
                )
                x += b.w + gap
            }
            y += rowH + gap
        }
        return result.map { it!! }
    }

    fun initialState(puzzle: TangramPuzzle, wide: Boolean) =
        TangramState(trayPlacements(puzzle, wide), (0 until 7).toList(), 0, wide)

    /** After the window changes shape, pieces still in the tray move to the new tray. */
    fun relayout(puzzle: TangramPuzzle, s: TangramState, wide: Boolean): TangramState {
        val tray = trayPlacements(puzzle, wide)
        val (w, h) = worldSize(wide)
        val ps = s.placements.mapIndexed { i, p ->
            when {
                !inZone(p) -> tray[i]
                else -> p.copy(x = p.x.coerceIn(0.2, w - 0.2), y = p.y.coerceIn(0.2, h - 0.2))
            }
        }
        return s.copy(placements = ps, wide = wide)
    }

    fun parse(data: JSONObject): TangramPuzzle {
        val sol = data.getJSONArray("solution")
        val solution = (0 until sol.length()).map { i ->
            val o = sol.getJSONObject(i)
            val a = o.getJSONArray("p")
            PieceKind.valueOf(o.getString("k")) to (0 until a.length() / 2).map { Pt(a.getDouble(2 * it), a.getDouble(2 * it + 1)) }
        }
        val rot = data.getJSONArray("rot")
        val flip = data.getJSONArray("flip")
        return TangramPuzzle(
            data.getString("name"),
            data.getBoolean("guide"),
            solution,
            (0 until 7).map { rot.getInt(it) },
            (0 until 7).map { flip.getBoolean(it) },
        )
    }
}

// ---------------------------------------------------------------------------------------------
// Catalogue / generator
// ---------------------------------------------------------------------------------------------

/**
 * A target given by one known solution: "K x,y x,y …; …" with K in L M S Q P.
 * [frame]: 'A' coordinates as written; 'D' coordinates × √2 (pieces turned 45°, square upright);
 * 'R' the 'A' figure turned 45°.
 */
class TangramShape(val name: String, val frame: Char, val spec: String)

object TangramGen : LocalGenerator {
    override val rules =
        "일곱 조각(큰 삼각형 2, 중간 삼각형 1, 작은 삼각형 2, 정사각형 1, 평행사변형 1)을 모두 써서 " +
            "가운데 그림자를 빈틈없이 채우세요. 조각을 끌어서 옮기고, 조각을 누르면 45°씩 돌아가요. " +
            "평행사변형은 '뒤집기' 버튼으로 뒤집을 수 있어요. 꼭짓점 가까이에 놓으면 자석처럼 딱 붙어요."

    override fun levelInfo(level: Level): String = when (level) {
        Level.EASY -> "기본 도형 ${EASY_SHAPES.size}가지 · 조각 위치 안내선 표시"
        Level.MEDIUM -> "도형과 간단한 그림 ${MEDIUM_SHAPES.size}가지 · 안내선 없음"
        Level.HARD -> "동물·사물 그림 ${HARD_SHAPES.size}가지 · 안내선 없음"
    }

    private val EASY_SHAPES = listOf(
        TangramShape("정사각형", 'A', "L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 2,0 4,0 4,2; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4"),
        TangramShape("큰 삼각형", 'A', "L 4,0 4,4 2,2; L 4,4 0,4 2,2; M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4"),
        TangramShape("직사각형", 'D', "L 0,0 2,0 0,2; L 2,2 0,2 2,0; M 2,0 4,0 3,1; S 2,1 2,0 3,1; Q 2,1 3,1 3,2 2,2; P 4,0 4,1 3,2 3,1; S 4,2 3,2 4,1"),
        TangramShape("사다리꼴", 'A', "L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 4,2 4,4 6,4; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4"),
        TangramShape("평행사변형", 'A', "M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4; L 8,4 4,4 6,6; L 8,4 8,8 6,6"),
        TangramShape("마름모", 'R', "L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 2,0 4,0 4,2; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4"),
    )
    private val MEDIUM_SHAPES = listOf(
        TangramShape("직각삼각형", 'R', "L 4,0 4,4 2,2; L 4,4 0,4 2,2; M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4"),
        TangramShape("육각형", 'A', "L 2,0 2,4 0,2; M 4,0 4,2 2,0; L 2,4 2,0 4,2; S 4,4 2,4 3,3; Q 4,2 5,3 4,4 3,3; P 5,3 5,1 4,0 4,2; S 5,3 5,1 6,2"),
        TangramShape("하트", 'A', "L 2,0 2,4 0,2; L 2,4 2,0 4,2; M 4,4 2,4 4,2; S 2,4 4,4 3,5; Q 4,0 5,1 4,2 3,1; P 5,1 5,3 4,4 4,2; S 5,3 5,1 6,2"),
        TangramShape("집", 'D', "L 2,2 0,2 2,0; M 1,2 3,2 2,3; S 1,3 1,2 2,3; Q 1,3 2,3 2,4 1,4; L 2,2 2,0 4,2; P 3,2 3,3 2,4 2,3; S 3,4 2,4 3,3"),
        TangramShape("물고기", 'A', "L 2,0 2,4 0,2; L 2,0 6,0 4,2; S 2,2 2,0 3,1; Q 3,1 4,2 3,3 2,2; M 2,4 2,2 4,4; S 5,3 3,3 4,2; P 3,3 5,3 6,4 4,4"),
        TangramShape("방패", 'R', "L 2,0 2,4 0,2; M 4,0 4,2 2,0; L 2,4 2,0 4,2; S 4,4 2,4 3,3; Q 4,2 5,3 4,4 3,3; P 5,3 5,1 4,0 4,2; S 5,3 5,1 6,2"),
        TangramShape("기울어진 평행사변형", 'R', "M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4; L 8,4 4,4 6,6; L 8,4 8,8 6,6"),
    )
    private val HARD_SHAPES = listOf(
        TangramShape("고양이", 'A', "Q 2,1 3,2 2,3 1,2; S 1,2 2,1 1,0; S 3,2 2,1 3,0; L 5,0 5,4 3,2; L 5,4 1,4 3,2; P 5,0 5,2 6,1 6,-1; M 1,4 3,4 1,6"),
        TangramShape("의자", 'D', "S 0,0 1,0 0,1; M 1,0 1,2 0,1; P 1,3 1,2 0,1 0,2; L 0,4 0,2 2,4; Q 0,4 1,4 1,5 0,5; L 3,3 3,5 1,3; S 2,5 2,4 3,5"),
        TangramShape("사람", 'D', "L 2,1 2,3 0,1; L 2,6 0,6 2,4; Q 1,0 2,0 2,1 1,1; M 1,4 1,2 2,3; P 2,3 2,4 1,5 1,4; S 2,1 3,1 2,2; S 2,6 2,5 3,6"),
        TangramShape("돛단배", 'A', "M 0,2 0,4 2,4; S 0,0 0,2 1,1; Q 0,2 1,1 2,2 1,3; S 1,3 2,2 3,3; P 1,3 3,3 4,4 2,4; L 0,4 4,4 2,6; L 2,6 4,4 6,6"),
        TangramShape("작은 배", 'A', "L 0,4 4,4 2,6; M 4,4 2,4 4,2; L 6,6 2,6 4,4; S 4,4 4,2 5,3; Q 5,3 6,4 5,5 4,4; P 8,4 6,4 5,5 7,5; S 5,5 7,5 6,6"),
        TangramShape("창고 딸린 집", 'R', "M 0,0 2,0 0,2; L 2,0 2,4 0,2; S 2,4 2,6 1,5; L 2,4 2,0 4,2; P 3,3 3,5 2,6 2,4; Q 4,2 5,3 4,4 3,3; S 3,5 3,3 4,4"),
        TangramShape("새", 'R', "L 2,2 2,6 0,4; L 4,0 4,4 2,2; S 2,4 2,2 3,3; Q 3,3 4,4 3,5 2,4; M 2,6 2,4 4,6; P 6,4 4,4 3,5 5,5; S 3,5 5,5 4,6"),
        TangramShape("로켓", 'D', "L 1,4 -1,4 1,2; M 2,1 0,1 1,0; L 0,1 2,1 0,3; S 2,2 1,2 2,1; Q 1,2 2,2 2,3 1,3; P 1,3 2,3 3,4 2,4; S 1,4 1,3 2,4"),
    )

    fun shapes(level: Level): List<TangramShape> = when (level) {
        Level.EASY -> EASY_SHAPES
        Level.MEDIUM -> MEDIUM_SHAPES
        Level.HARD -> HARD_SHAPES
    }

    /** Solution polygons in world coordinates, centred in the target zone. */
    fun solutionOf(shape: TangramShape): List<Pair<PieceKind, List<Pt>>> {
        val r2 = sqrt(2.0)
        val raw = shape.spec.split(';').map { part ->
            val tokens = part.trim().split(Regex("\\s+"))
            val kind = PieceKind.valueOf(tokens[0])
            kind to tokens.drop(1).map { t ->
                val (a, b) = t.split(',').map { it.toDouble() }
                when (shape.frame) {
                    'D' -> Pt(a * r2, b * r2)
                    'R' -> Pt((a - b) / r2, (a + b) / r2)
                    else -> Pt(a, b)
                }
            }
        }
        val all = raw.flatMap { it.second }
        val cx = (all.minOf { it.x } + all.maxOf { it.x }) / 2
        val cy = (all.minOf { it.y } + all.maxOf { it.y }) / 2
        val z = TangramRules.ZONE / 2
        return raw.map { (k, poly) -> k to poly.map { Pt(it.x - cx + z, it.y - cy + z) } }
    }

    override fun generate(level: Level, rnd: Random): JSONObject {
        val list = shapes(level)
        val shape = list[rnd.nextInt(list.size)]
        val solution = solutionOf(shape)
        // tray pieces start lying flat (90° steps that keep them wide rather than tall)
        val rot = TangramRules.PIECES.map { k ->
            when (k) {
                PieceKind.M, PieceKind.Q -> 2 * rnd.nextInt(4)
                else -> 4 * rnd.nextInt(2)
            }
        }
        val flip = TangramRules.PIECES.map { k -> k == PieceKind.P && level != Level.EASY && rnd.nextBoolean() }
        return JSONObject()
            .put("name", shape.name)
            .put("guide", level == Level.EASY)
            .put("solution", JSONArray().apply {
                for ((k, poly) in solution) {
                    put(JSONObject().put("k", k.name).put("p", JSONArray().apply { poly.forEach { put(it.x); put(it.y) } }))
                }
            })
            .put("rot", JSONArray(rot))
            .put("flip", JSONArray(flip))
    }
}

// ---------------------------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------------------------

private val PieceColors = listOf(
    Color(0xFFE53935), Color(0xFF1E88E5), Color(0xFFFDD835), Color(0xFF43A047),
    Color(0xFF8E24AA), Color(0xFFFB8C00), Color(0xFF00ACC1),
)
private val Silhouette = Color(0xFF37474F)

/** Progress for "이어서 하기": every piece's placement, the drawing order, the move count, the layout and the hints shown. */
internal object TangramSave {
    fun encode(s: TangramState, hints: List<Int>): JSONObject = JSONObject()
        .put("placements", JSONArray(s.placements.map { p ->
            JSONObject().put("rot", p.rot).put("flip", p.flip).put("x", p.x).put("y", p.y)
        }))
        .put("order", JSONArray(s.order))
        .put("moves", s.moves)
        .put("wide", s.wide)
        .put("hints", JSONArray(hints))

    fun decode(o: JSONObject): Pair<TangramState, List<Int>> {
        val pa = o.getJSONArray("placements")
        require(pa.length() == 7)
        val placements = (0 until 7).map { i ->
            val p = pa.getJSONObject(i)
            Placement(p.getInt("rot"), p.getBoolean("flip"), p.getDouble("x"), p.getDouble("y"))
        }
        val oa = o.getJSONArray("order")
        val order = (0 until oa.length()).map { oa.getInt(it) }
        require(order.sorted() == (0 until 7).toList())
        val ha = o.optJSONArray("hints") ?: JSONArray()
        val hints = (0 until ha.length()).map { ha.getInt(it) }
        require(hints.all { it in 0 until 7 })
        return TangramState(placements, order, o.optInt("moves"), o.optBoolean("wide")) to hints
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TangramScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val puzzle = remember { TangramRules.parse(data) }
    val outline = remember { TangramRules.outlineVertices(puzzle) }
    val saved = remember { cb.restore { TangramSave.decode(it) } }
    val history = remember { History(saved?.first ?: TangramRules.initialState(puzzle, false)) }
    val s = history.state
    val hints = remember { mutableStateListOf<Int>().also { l -> saved?.second?.let { l.addAll(it) } } }
    // saved only when a move is committed (moves/undo/reset), a hint is taken or the layout changes — not on every drag frame
    AutoSave(cb.onSave, Triple(s.moves, hints.toList(), s.wide)) { TangramSave.encode(history.state, hints) }
    var reported by remember { mutableStateOf(false) }
    val solved = remember(s.placements) { TangramRules.isSolved(puzzle, s) }
    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    /** Puts piece [id] on top and records the new state as one undo step. */
    fun commit(before: TangramState, id: Int, moved: TangramState) {
        val snapped = TangramRules.snap(puzzle, outline, moved, id)
        if (snapped.placements == before.placements) {
            history.replace(before)
            return
        }
        history.replace(before)
        history.push(snapped.copy(order = before.order - id + id, moves = before.moves + 1))
    }

    fun rotate(id: Int) {
        val cur = history.state
        if (TangramRules.isSolved(puzzle, cur)) return
        val p = cur.placements[id]
        commit(cur, id, cur.copy(placements = cur.placements.toMutableList().also { it[id] = p.copy(rot = (p.rot + 1) % 8) }))
    }

    fun flipParallelogram() {
        val cur = history.state
        if (TangramRules.isSolved(puzzle, cur)) return
        val id = 6
        val p = cur.placements[id]
        commit(cur, id, cur.copy(placements = cur.placements.toMutableList().also { it[id] = p.copy(flip = !p.flip) }))
    }

    /** A solution piece the player hasn't placed exactly yet, shown as a dashed outline. */
    fun hint() {
        val polys = TangramRules.piecePolygons(history.state)
        fun placed(j: Int): Boolean {
            val (kind, target) = puzzle.solution[j]
            return polys.indices.any { i ->
                TangramRules.PIECES[i] == kind && polys[i].all { v -> target.any { it.dist(v) < 0.05 } }
            }
        }
        val j = puzzle.solution.indices.firstOrNull { it !in hints && !placed(it) } ?: return
        hints += j
    }

    GameScaffold(
        title = "칠교 맞추기",
        subtitle = "${level.label} · ${puzzle.name} · 이동 ${s.moves}" + if (hints.isNotEmpty()) " · 힌트 ${hints.size}" else "",
        onBack = cb.onBack,
        background = Color(0xFFE0F2F1),
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "조각을 끌어 그림자를 채우세요 · 누르면 45° 회전",
                color = Color(0xFF004D40),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 6.dp),
            )
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).padding(8.dp)) {
                val density = LocalDensity.current
                val wPx = with(density) { maxWidth.toPx() }
                val hPx = with(density) { maxHeight.toPx() }
                val (pw, ph) = TangramRules.worldSize(false)
                val (ww, wh) = TangramRules.worldSize(true)
                val wide = min(wPx / ww, hPx / wh) > min(wPx / pw, hPx / ph)
                val (worldW, worldH) = TangramRules.worldSize(wide)
                val scale = min(wPx / worldW, hPx / worldH).toFloat()
                val ox = ((wPx - worldW * scale) / 2).toFloat()
                val oy = ((hPx - worldH * scale) / 2).toFloat()

                LaunchedEffect(wide, s.wide) {
                    if (history.state.wide != wide) history.replace(TangramRules.relayout(puzzle, history.state, wide))
                }

                fun toWorld(o: Offset) = Pt(((o.x - ox) / scale).toDouble(), ((o.y - oy) / scale).toDouble())
                fun hit(w: Pt): Int? {
                    val cur = history.state
                    val polys = TangramRules.piecePolygons(cur)
                    cur.order.asReversed().firstOrNull { TangramRules.inside(polys[it], w.x, w.y) }?.let { return it }
                    // small pieces: accept a touch just outside them too
                    return cur.order.asReversed()
                        .map { it to TangramRules.centroid(polys[it]).dist(w) }
                        .filter { it.second < 0.9 }
                        .minByOrNull { it.second }?.first
                }

                Canvas(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(scale, ox, oy) {
                            detectTapGestures { o -> hit(toWorld(o))?.let { rotate(it) } }
                        }
                        .pointerInput(scale, ox, oy) {
                            var dragId: Int? = null
                            var before: TangramState? = null
                            detectDragGestures(
                                onDragStart = { o ->
                                    val cur = history.state
                                    dragId = if (TangramRules.isSolved(puzzle, cur)) null else hit(toWorld(o))
                                    before = cur
                                    dragId?.let { id -> history.replace(cur.copy(order = cur.order - id + id)) }
                                },
                                onDragEnd = {
                                    val id = dragId
                                    val b = before
                                    if (id != null && b != null) {
                                        val cur = history.state
                                        val (w, h) = TangramRules.worldSize(cur.wide)
                                        val p = cur.placements[id]
                                        val clamped = p.copy(x = p.x.coerceIn(0.2, w - 0.2), y = p.y.coerceIn(0.2, h - 0.2))
                                        commit(b, id, cur.copy(placements = cur.placements.toMutableList().also { it[id] = clamped }))
                                    }
                                    dragId = null
                                },
                                onDragCancel = {
                                    before?.let { history.replace(it) }
                                    dragId = null
                                },
                            ) { change, amount ->
                                val id = dragId ?: return@detectDragGestures
                                change.consume()
                                val cur = history.state
                                val p = cur.placements[id]
                                history.replace(
                                    cur.copy(
                                        placements = cur.placements.toMutableList().also {
                                            it[id] = p.copy(x = p.x + amount.x / scale, y = p.y + amount.y / scale)
                                        },
                                    ),
                                )
                            }
                        },
                ) {
                    drawBoard(puzzle, s, hints, scale, ox, oy, solved)
                }
            }
            FlowRow(
                Modifier.fillMaxWidth().background(Color(0xFFB2DFDB)).padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                SmallAction("되돌리기", enabled = history.canUndo && !solved) { history.undo() }
                SmallAction("처음부터", enabled = history.canUndo && !solved) {
                    hints.clear()
                    history.reset(TangramRules.initialState(puzzle, history.state.wide))
                }
                SmallAction("뒤집기", enabled = !solved) { flipParallelogram() }
                SmallAction("힌트", enabled = !solved && hints.size < 7) { hint() }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = "🎉 완성!",
            message = "'${puzzle.name}'을(를) ${s.moves}번 만에 맞췄어요." +
                if (hints.isEmpty()) "\n힌트 없이 풀었어요!" else "\n힌트 ${hints.size}회 사용",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}

private fun DrawScope.drawBoard(
    puzzle: TangramPuzzle,
    s: TangramState,
    hints: List<Int>,
    scale: Float,
    ox: Float,
    oy: Float,
    solved: Boolean,
) {
    fun sp(p: Pt) = Offset(ox + p.x.toFloat() * scale, oy + p.y.toFloat() * scale)
    fun path(poly: List<Pt>) = Path().apply {
        moveTo(sp(poly[0]).x, sp(poly[0]).y)
        for (k in 1 until poly.size) lineTo(sp(poly[k]).x, sp(poly[k]).y)
        close()
    }
    val (w, h) = TangramRules.worldSize(s.wide)
    val z = TangramRules.ZONE.toFloat() * scale
    // target zone and tray
    drawRoundRect(Color.White, Offset(ox, oy), Size(z, z), CornerRadius(scale * 0.4f))
    if (s.wide) {
        drawRoundRect(Color(0xFFCFE8E5), Offset(ox + z + scale * 0.2f, oy), Size(((w - TangramRules.ZONE - 0.2) * scale).toFloat(), z), CornerRadius(scale * 0.4f))
    } else {
        drawRoundRect(Color(0xFFCFE8E5), Offset(ox, oy + z + scale * 0.2f), Size(z, ((h - TangramRules.ZONE - 0.2) * scale).toFloat()), CornerRadius(scale * 0.4f))
    }
    // silhouette: every solution piece in one colour; a thin stroke of the same colour hides the seams
    val target = if (solved) Color(0xFF2E7D32) else Silhouette
    for ((_, poly) in puzzle.solution) {
        val p = path(poly)
        drawPath(p, target)
        drawPath(p, target, style = Stroke(width = 1.5f))
    }
    if (puzzle.guide && !solved) {
        for ((_, poly) in puzzle.solution) drawPath(path(poly), Color.White.copy(alpha = 0.35f), style = Stroke(width = 1.5f))
    }
    // pieces
    val polys = TangramRules.piecePolygons(s)
    for (id in s.order) {
        val p = path(polys[id])
        drawPath(p, PieceColors[id].copy(alpha = 0.93f))
        drawPath(p, Color.Black.copy(alpha = 0.35f), style = Stroke(width = 2f))
    }
    // hints on top: dashed outline where a piece belongs
    for (j in hints) {
        drawPath(
            path(puzzle.solution[j].second),
            Color(0xFFFFEB3B),
            style = Stroke(width = 4f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f))),
        )
    }
}
