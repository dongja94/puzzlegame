package com.minipuzzle.app

import com.minipuzzle.app.blocks.BOARD
import com.minipuzzle.app.blocks.BlockShapes
import com.minipuzzle.app.blocks.BlocksGen
import com.minipuzzle.app.blocks.BlocksRules
import com.minipuzzle.app.blocks.BlocksSave
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.poly.PolyGen
import com.minipuzzle.app.poly.PolySave
import com.minipuzzle.app.poly.PolyState
import com.minipuzzle.app.tangram.TangramGen
import com.minipuzzle.app.tangram.TangramRules
import com.minipuzzle.app.tangram.TangramSave
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import kotlin.random.Random

/** "이어서 하기": the saved progress of the piece puzzles reads back exactly. */
class PieceSaveTest {
    /** Goes through a JSON string, like the stored save does. */
    private fun viaString(o: JSONObject) = JSONObject(o.toString())

    @Test
    fun tangramRoundTrip() {
        for (level in Level.entries) {
            val puzzle = TangramRules.parse(TangramGen.generate(level, Random(7)))
            val start = TangramRules.initialState(puzzle, true)
            val moved = start.copy(
                placements = start.placements.toMutableList().also { it[2] = it[2].copy(rot = 3, flip = true, x = 4.125, y = 2.3333333) },
                order = start.order - 2 + 2,
                moves = 5,
            )
            val hints = listOf(4, 1)
            val (state, h) = TangramSave.decode(viaString(TangramSave.encode(moved, hints)))
            assertEquals(moved, state)
            assertEquals(hints, h)
        }
    }

    @Test
    fun polyRoundTrip() {
        for (level in Level.entries) {
            val puzzle = PolyGen.parse(PolyGen.generate(level, Random(11)))
            val lat = puzzle.lattice
            val state = PolyState(
                shapes = puzzle.pieces.toMutableList().also { it[0] = lat.normalize(puzzle.solution[0]) },
                placed = mapOf(0 to puzzle.solution[0]),
                moves = 4,
                hints = 1,
            )
            assertEquals(state, PolySave.decode(viaString(PolySave.encode(state)), puzzle))
        }
    }

    @Test
    fun blocksRoundTrip() {
        for (level in Level.entries) {
            val params = BlocksGen.parse(BlocksGen.generate(level, Random(3)))
            var s = BlocksRules.initial(params)
            // play a few pieces wherever they fit, so the board, tray, deals and score all move on
            repeat(5) {
                val slot = s.tray.indices.firstOrNull { s.tray[it] >= 0 && BlocksRules.fitsAnywhere(s.board, BlockShapes.all[s.tray[it]]) }
                    ?: return@repeat
                val shape = BlockShapes.all[s.tray[slot]]
                val spot = (0..BOARD - shape.h).flatMap { y -> (0..BOARD - shape.w).map { x -> x to y } }
                    .first { (x, y) -> BlocksRules.canPlace(s.board, shape, x, y) }
                val r = BlocksRules.place(params, s, slot, spot.first, spot.second)
                assertNotNull(r)
                s = r!!.state
            }
            assertEquals(s, BlocksSave.decode(viaString(BlocksSave.encode(s))))
        }
    }
}
