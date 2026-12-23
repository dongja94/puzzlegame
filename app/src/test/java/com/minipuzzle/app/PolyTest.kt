package com.minipuzzle.app

import com.minipuzzle.app.core.Level
import com.minipuzzle.app.poly.Cell
import com.minipuzzle.app.poly.Lattice
import com.minipuzzle.app.poly.PolyGen
import com.minipuzzle.app.poly.PolyRules
import com.minipuzzle.app.poly.PolyState
import com.minipuzzle.app.poly.SquareLattice
import com.minipuzzle.app.poly.TriLattice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.random.Random

class PolyTest {
    private fun connected(lat: Lattice, cells: List<Cell>): Boolean {
        val set = cells.toSet()
        val seen = mutableSetOf(cells[0])
        val queue = ArrayDeque(listOf(cells[0]))
        while (queue.isNotEmpty()) {
            val c = queue.removeFirst()
            for (n in lat.neighbors(c)) if (n in set && seen.add(n)) queue.addLast(n)
        }
        return seen.size == set.size
    }

    @Test
    fun generatedPuzzlesAreConsistent() {
        val rnd = Random(5)
        for (level in Level.entries) repeat(40) {
            val p = PolyGen.parse(PolyGen.generate(level, rnd))
            val lat = p.lattice
            val tri = lat === TriLattice
            assertEquals("$level: piece cells must add up to the board", p.board.size, p.pieces.sumOf { it.size })
            assertEquals(p.board.size, p.board.toSet().size)
            val sizes = if (tri) 3..6 else 3..5
            assertTrue("$level: piece count ${p.pieces.size}", p.pieces.size in 4..11)
            for (pc in p.pieces) {
                assertTrue("$level: piece size ${pc.size}", pc.size in sizes)
                assertTrue("$level: piece not connected $pc", connected(lat, pc))
            }
            // the stored solution tiles the board exactly once
            val covered = p.solution.flatten()
            assertEquals(covered.size, covered.toSet().size)
            assertEquals(p.board.toSet(), covered.toSet())
            for (i in p.pieces.indices) {
                // each solution placement is a rotation/mirror image of the tray piece …
                val orients = PolyRules.orientations(lat, p.pieces[i]).map { it.toSet() }
                assertTrue("$level: piece $i not an orientation of its solution", lat.normalize(p.solution[i]).toSet() in orients)
                // … and the placement search can find that spot on an empty board
                val shape = lat.normalize(p.solution[i])
                val spots = PolyRules.placements(lat, shape, p.board.toSet(), emptySet()).map { it.toSet() }
                assertTrue(p.solution[i].toSet() in spots)
            }
            val done = PolyState(p.pieces, p.solution.indices.associateWith { p.solution[it] })
            assertTrue(PolyRules.solved(p, done))
            assertTrue(!PolyRules.solved(p, PolyState(p.pieces, emptyMap())))
        }
    }

    @Test
    fun triangleBoardHasNSquaredCellsAndIsConnected() {
        for (n in 1..8) {
            val cells = PolyGen.boardCells(true, n, n)
            assertEquals(n * n, cells.size)
            assertTrue(connected(TriLattice, cells))
            // apex-up orientation count: n(n+1)/2 one way, n(n-1)/2 the other
            val up = cells.count { TriLattice.isUp(it) }
            assertEquals(setOf(n * (n + 1) / 2, n * (n - 1) / 2), setOf(up, n * n - up))
        }
    }

    private fun sample(): List<Cell> = (-6..6).flatMap { a -> (-6..6).flatMap { c -> listOf(-1, -2).map { s -> Cell(a, s - a - c, c) } } }

    @Test
    fun triangleRotationSixTimesIsIdentityAndKeepsAdjacency() {
        for (c in sample()) {
            var r = c
            repeat(6) { r = TriLattice.rot(r) }
            assertEquals(c, r)
            assertTrue("rotation must swap orientation", TriLattice.isUp(c) != TriLattice.isUp(TriLattice.rot(c)))
            assertEquals(TriLattice.neighbors(c).map(TriLattice::rot).toSet(), TriLattice.neighbors(TriLattice.rot(c)).toSet())
            assertEquals(TriLattice.neighbors(c).map(TriLattice::flip).toSet(), TriLattice.neighbors(TriLattice.flip(c)).toSet())
            assertEquals(c, TriLattice.flip(TriLattice.flip(c)))
            // neighbours are symmetric and really share an edge (two vertices)
            for (n in TriLattice.neighbors(c)) {
                assertTrue(c in TriLattice.neighbors(n))
                val shared = TriLattice.polygon(c).count { v -> TriLattice.polygon(n).any { abs(it.x - v.x) < 1e-9 && abs(it.y - v.y) < 1e-9 } }
                assertEquals(2, shared)
            }
        }
    }

    @Test
    fun rotatedShapesKeepTheirSize() {
        // a 60° turn of a cell is a rigid motion: distances between centres are preserved
        val cells = sample().take(40)
        for (x in cells) for (y in cells) {
            val d0 = TriLattice.center(x).let { p -> TriLattice.center(y).let { q -> Math.hypot(p.x - q.x, p.y - q.y) } }
            val rx = TriLattice.rot(x)
            val ry = TriLattice.rot(y)
            val d1 = TriLattice.center(rx).let { p -> TriLattice.center(ry).let { q -> Math.hypot(p.x - q.x, p.y - q.y) } }
            assertEquals(d0, d1, 1e-9)
        }
    }

    @Test
    fun squareRotationAndFreeShapes() {
        val c = Cell(2, -3)
        var r = c
        repeat(4) { r = SquareLattice.rot(r) }
        assertEquals(c, r)
        // L tetromino has 8 orientations, T 4, square 1
        val l = listOf(Cell(0, 0), Cell(0, 1), Cell(0, 2), Cell(1, 2))
        val t = listOf(Cell(0, 0), Cell(1, 0), Cell(2, 0), Cell(1, 1))
        val o = listOf(Cell(0, 0), Cell(1, 0), Cell(0, 1), Cell(1, 1))
        assertEquals(8, PolyRules.orientations(SquareLattice, l).size)
        assertEquals(4, PolyRules.orientations(SquareLattice, t).size)
        assertEquals(1, PolyRules.orientations(SquareLattice, o).size)
        // triangle: the straight 3-strip has 6 orientations (3 positions × 2 parities), a single triangle 2
        assertEquals(2, PolyRules.orientations(TriLattice, listOf(Cell(0, 0, -1))).size)
        val strip = listOf(Cell(0, 0, -1), Cell(0, -1, -1), Cell(0, -1, 0))
        assertTrue(connected(TriLattice, strip))
        assertEquals(6, PolyRules.orientations(TriLattice, strip).size)
    }
}
