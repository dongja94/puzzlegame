package com.minipuzzle.app

import com.minipuzzle.app.blocks.BOARD
import com.minipuzzle.app.blocks.BlockShapes
import com.minipuzzle.app.blocks.BlocksGen
import com.minipuzzle.app.blocks.BlocksRules
import com.minipuzzle.app.blocks.BlocksState
import com.minipuzzle.app.blocks.STONE
import com.minipuzzle.app.core.Level
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class BlocksTest {
    private val params = BlocksGen.params(Level.MEDIUM, 42L)
    private val dot = BlockShapes.find(listOf(0 to 0))
    private val i3 = BlockShapes.find(listOf(0 to 0, 1 to 0, 2 to 0))
    private val o2 = BlockShapes.find(listOf(0 to 0, 1 to 0, 0 to 1, 1 to 1))
    private val o3 = BlockShapes.find((0..2).flatMap { y -> (0..2).map { x -> x to y } })

    private fun empty() = List(BOARD * BOARD) { 0 }

    @Test
    fun shapeCatalogue() {
        // orientation counts: dot 1, domino 2, I3 2, corner 4, I4 2, O2 1, L 8, T 4, S/Z 4, I5 2, O3 1, big corner 4, 2x3 2
        assertEquals(listOf(1, 2, 2, 4, 2, 1, 8, 4, 4, 2, 1, 4, 2), BlockShapes.families.map { it.size })
        assertEquals(BlockShapes.all.size, BlockShapes.all.map { it.cells }.toSet().size)
        for (s in BlockShapes.all) assertTrue(s.cells.all { (x, y) -> x >= 0 && y >= 0 })
    }

    @Test
    fun placementValidity() {
        val b = empty().toMutableList().also { it[0] = 1 }
        assertFalse(BlocksRules.canPlace(b, dot, 0, 0)) // occupied
        assertTrue(BlocksRules.canPlace(b, dot, 1, 0))
        assertFalse(BlocksRules.canPlace(b, i3, 6, 0)) // sticks out on the right
        assertTrue(BlocksRules.canPlace(b, i3, 5, 0))
        assertFalse(BlocksRules.canPlace(b, o3, 6, 6))
        assertFalse(BlocksRules.canPlace(b, dot, -1, 0))
    }

    @Test
    fun rowAndColumnClearTogetherAndScore() {
        // row 0 full except (0,0), column 0 full except (0,0): a dot at (0,0) clears both lines
        val b = empty().toMutableList()
        for (x in 1 until BOARD) b[x] = 1
        for (y in 1 until BOARD) b[y * BOARD] = 2
        b[3 * BOARD + 4] = 3 // unrelated block survives
        val s = BlocksState(b, listOf(dot.id, i3.id, o2.id), 1)
        val r = BlocksRules.place(params, s, 0, 0, 0)
        assertNotNull(r)
        r!!
        assertEquals(2, r.lines)
        assertEquals(15, r.cleared.size) // 8 + 8 - 1 shared cell
        assertTrue((0 until BOARD).all { r.state.board[it] == 0 && r.state.board[it * BOARD] == 0 })
        assertEquals(3, r.state.board[3 * BOARD + 4])
        assertEquals(1 + BlocksRules.lineBonus(2), r.gained)
        assertEquals(r.gained, r.state.score)
        assertEquals(1, r.state.combo)
        assertEquals(listOf(-1, i3.id, o2.id), r.state.tray)
    }

    @Test
    fun comboCountsConsecutiveClears() {
        val b = empty().toMutableList()
        for (x in 1 until BOARD) b[x] = 1 // row 0 needs (0,0)
        for (x in 1 until BOARD) b[2 * BOARD + x] = 1 // row 2 needs (0,2)
        var s = BlocksState(b, listOf(dot.id, dot.id, i3.id), 1)
        s = BlocksRules.place(params, s, 0, 0, 0)!!.state
        assertEquals(1, s.combo)
        val r = BlocksRules.place(params, s, 1, 0, 2)!!
        assertEquals(2, r.state.combo)
        assertEquals(1 + BlocksRules.lineBonus(1) + BlocksRules.comboBonus(2, 1), r.gained)
        // a placement that clears nothing resets the combo
        val r2 = BlocksRules.place(params, r.state, 2, 3, 5)!!
        assertEquals(0, r2.state.combo)
        assertEquals(3, r2.gained)
    }

    @Test
    fun newSetAfterAllThreeUsed() {
        val s = BlocksState(empty(), listOf(dot.id, -1, -1), 1)
        val r = BlocksRules.place(params, s, 0, 4, 4)!!
        assertEquals(2, r.state.deals)
        assertTrue(r.state.tray.all { it >= 0 })
        assertEquals(BlocksRules.deal(params, r.state.board, 1), r.state.tray)
    }

    @Test
    fun gameOverDetection() {
        // checkerboard: no two adjacent free cells, so only a single dot fits
        val b = List(BOARD * BOARD) { i -> if ((i / BOARD + i % BOARD) % 2 == 0) 0 else 1 }
        assertTrue(BlocksRules.gameOver(BlocksState(b, listOf(i3.id, o2.id, -1), 1)))
        assertFalse(BlocksRules.gameOver(BlocksState(b, listOf(i3.id, dot.id, -1), 1)))
        val full = List(BOARD * BOARD) { 1 }
        assertTrue(BlocksRules.gameOver(BlocksState(full, listOf(dot.id, -1, -1), 1)))
        assertNull(BlocksRules.place(params, BlocksState(full, listOf(dot.id, -1, -1), 1), 0, 0, 0))
    }

    @Test
    fun dealingIsDeterministic() {
        for (level in Level.entries) {
            val data = BlocksGen.generate(level, Random(7))
            val p = BlocksGen.parse(data)
            assertEquals(BlocksRules.initial(p), BlocksRules.initial(BlocksGen.parse(BlocksGen.generate(level, Random(7)))))
            for (k in 0 until 20) assertEquals(BlocksRules.deal(p, empty(), k), BlocksRules.deal(p, empty(), k))
            val st = BlocksRules.initial(p)
            assertEquals(p.prefill, st.board.count { it == STONE })
            assertTrue(BlocksRules.clearCells(st.board).isEmpty())
            assertEquals(3, st.tray.size)
        }
    }

    @Test
    fun easyDealerGuaranteesAFit() {
        val easy = BlocksGen.params(Level.EASY, 99L)
        val rnd = Random(3)
        repeat(300) { k ->
            // random crowded board where only small pieces may fit
            val b = List(BOARD * BOARD) { if (rnd.nextInt(100) < 72) 1 else 0 }
            val anyFits = BlockShapes.all.any { BlocksRules.fitsAnywhere(b, it) }
            val tray = BlocksRules.deal(easy, b, k)
            if (anyFits) assertTrue("deal $k should contain a piece that fits", tray.any { BlocksRules.fitsAnywhere(b, BlockShapes.all[it]) })
        }
    }

    @Test
    fun simulatedGamesStayConsistent() {
        // greedy self-play: every move keeps the board free of full lines and the score monotone
        for (level in Level.entries) {
            val p = BlocksGen.parse(BlocksGen.generate(level, Random(level.ordinal + 1L)))
            var s = BlocksRules.initial(p)
            var moves = 0
            while (!BlocksRules.gameOver(s) && moves < 400) {
                val slot = s.tray.indices.first { s.tray[it] >= 0 && BlocksRules.fitsAnywhere(s.board, BlockShapes.all[s.tray[it]]) }
                val shape = BlockShapes.all[s.tray[slot]]
                val spot = (0..BOARD - shape.h).flatMap { y -> (0..BOARD - shape.w).map { x -> x to y } }
                    .first { (x, y) -> BlocksRules.canPlace(s.board, shape, x, y) }
                val r = BlocksRules.place(p, s, slot, spot.first, spot.second)!!
                assertTrue(r.state.score > s.score)
                assertTrue(BlocksRules.clearCells(r.state.board).isEmpty())
                s = r.state
                moves++
            }
            assertTrue("$level: game should last a while ($moves)", moves >= 8)
        }
    }
}
