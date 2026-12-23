package com.minipuzzle.app

import com.minipuzzle.app.core.Level
import com.minipuzzle.app.tangram.PieceKind
import com.minipuzzle.app.tangram.Placement
import com.minipuzzle.app.tangram.Pt
import com.minipuzzle.app.tangram.TangramGen
import com.minipuzzle.app.tangram.TangramPuzzle
import com.minipuzzle.app.tangram.TangramRules
import com.minipuzzle.app.tangram.TangramState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.random.Random

class TangramTest {
    private val all = Level.entries.flatMap { lv -> TangramGen.shapes(lv).map { lv to it } }

    private fun puzzleOf(name: String, sol: List<Pair<PieceKind, List<Pt>>>) =
        TangramPuzzle(name, false, sol, List(7) { 0 }, List(7) { false })

    /** Solution placements assigned to piece ids (the two L's and two S's in solution order). */
    private fun solvedState(sol: List<Pair<PieceKind, List<Pt>>>): TangramState {
        val free = TangramRules.PIECES.indices.toMutableList()
        val ps = arrayOfNulls<Placement>(7)
        for ((kind, poly) in sol) {
            val id = free.first { TangramRules.PIECES[it] == kind }
            free.remove(id)
            ps[id] = TangramRules.matchPlacement(kind, poly)
        }
        return TangramState(ps.map { it!! }, (0 until 7).toList())
    }

    private fun sharesEdge(a: List<Pt>, b: List<Pt>): Boolean {
        for (i in a.indices) for (j in b.indices) {
            val p1 = a[i]
            val p2 = a[(i + 1) % a.size]
            val q1 = b[j]
            val q2 = b[(j + 1) % b.size]
            val dx = p2.x - p1.x
            val dy = p2.y - p1.y
            fun cross(px: Double, py: Double) = dx * py - dy * px
            if (abs(cross(q1.x - p1.x, q1.y - p1.y)) > 1e-6 || abs(cross(q2.x - p1.x, q2.y - p1.y)) > 1e-6) continue
            val l = dx * dx + dy * dy
            val t1 = ((q1.x - p1.x) * dx + (q1.y - p1.y) * dy) / l
            val t2 = ((q2.x - p1.x) * dx + (q2.y - p1.y) * dy) / l
            if (minOf(1.0, maxOf(t1, t2)) - maxOf(0.0, minOf(t1, t2)) > 1e-6) return true
        }
        return false
    }

    @Test
    fun catalogueSolutionsAreValid() {
        assertTrue(all.size >= 20)
        for ((lv, shape) in all) {
            val sol = TangramGen.solutionOf(shape)
            val tag = "$lv ${shape.name}"
            assertEquals(tag, TangramRules.PIECES.sorted(), sol.map { it.first }.sorted())
            for ((k, poly) in sol) {
                assertEquals("$tag $k area", k.area, TangramRules.area(poly), 1e-6)
                assertNotNull("$tag $k is not that piece", TangramRules.matchPlacement(k, poly))
                for (v in poly) assertTrue("$tag outside the target zone", v.x in 0.2..TangramRules.ZONE - 0.2 && v.y in 0.2..TangramRules.ZONE - 0.2)
            }
            // no overlap, total area 16
            val polys = sol.map { it.second }
            val step = 0.05
            var covered = 0
            var x = 0.0137
            while (x < TangramRules.ZONE) {
                var y = 0.0291
                while (y < TangramRules.ZONE) {
                    val n = polys.count { TangramRules.inside(it, x, y) }
                    assertTrue("$tag overlaps at $x,$y", n <= 1)
                    if (n == 1) covered++
                    y += step
                }
                x += step
            }
            assertEquals("$tag area", 16.0, covered * step * step, 0.3)
            // one connected figure: pieces joined along edges
            val seen = mutableSetOf(0)
            val stack = ArrayDeque(listOf(0))
            while (stack.isNotEmpty()) {
                val i = stack.removeLast()
                for (j in polys.indices) if (j !in seen && sharesEdge(polys[i], polys[j])) {
                    seen += j
                    stack += j
                }
            }
            assertEquals("$tag not connected", 7, seen.size)
        }
    }

    @Test
    fun solutionIsJudgedSolvedAndPerturbationsAreNot() {
        for ((lv, shape) in all) {
            val sol = TangramGen.solutionOf(shape)
            val puzzle = puzzleOf(shape.name, sol)
            val solved = solvedState(sol)
            assertTrue("$lv ${shape.name} solution not accepted", TangramRules.isSolved(puzzle, solved))

            for (id in 0 until 7) {
                val p = solved.placements[id]
                val shifted = solved.copy(placements = solved.placements.toMutableList().also { it[id] = p.copy(x = p.x + 0.5) })
                assertFalse("$lv ${shape.name} piece $id shifted still accepted", TangramRules.isSolved(puzzle, shifted))
            }
            val p = solved.placements[6]
            val turned = solved.copy(placements = solved.placements.toMutableList().also { it[6] = p.copy(rot = p.rot + 1) })
            assertFalse("$lv ${shape.name} turned parallelogram accepted", TangramRules.isSolved(puzzle, turned))
            assertFalse(TangramRules.isSolved(puzzle, TangramRules.initialState(puzzle, false)))
        }
    }

    @Test
    fun snappingPullsANearlyPlacedPieceIntoPlace() {
        for ((_, shape) in all) {
            val sol = TangramGen.solutionOf(shape)
            val puzzle = puzzleOf(shape.name, sol)
            val outline = TangramRules.outlineVertices(puzzle)
            val solved = solvedState(sol)
            for (id in 0 until 7) {
                val p = solved.placements[id]
                val off = solved.copy(placements = solved.placements.toMutableList().also { it[id] = p.copy(x = p.x + 0.25, y = p.y - 0.2) })
                val snapped = TangramRules.snap(puzzle, outline, off, id).placements[id]
                assertEquals("${shape.name} piece $id x", p.x, snapped.x, 1e-9)
                assertEquals("${shape.name} piece $id y", p.y, snapped.y, 1e-9)
            }
        }
    }

    @Test
    fun generatedPuzzlesRoundTripAndTrayFitsBothLayouts() {
        val rnd = Random(5)
        for (lv in Level.entries) repeat(10) {
            val puzzle = TangramRules.parse(TangramGen.generate(lv, rnd))
            assertEquals(7, puzzle.solution.size)
            assertEquals(lv == Level.EASY, puzzle.guide)
            for (wide in listOf(false, true)) {
                val (w, h) = TangramRules.worldSize(wide)
                val s = TangramRules.initialState(puzzle, wide)
                val polys = TangramRules.piecePolygons(s)
                for (poly in polys) for (v in poly) {
                    assertTrue("tray piece outside the world ($wide)", v.x in 0.0..w && v.y in 0.0..h)
                    assertTrue(
                        "tray piece over the target zone ($wide)",
                        v.x >= TangramRules.ZONE - 1e-9 || v.y >= TangramRules.ZONE - 1e-9,
                    )
                }
                // tray pieces don't overlap one another
                var x = 0.0137
                while (x < w) {
                    var y = 0.0291
                    while (y < h) {
                        assertTrue(polys.count { TangramRules.inside(it, x, y) } <= 1)
                        y += 0.1
                    }
                    x += 0.1
                }
            }
        }
    }
}
