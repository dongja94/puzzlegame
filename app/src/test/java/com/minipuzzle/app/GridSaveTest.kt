package com.minipuzzle.app

import com.minipuzzle.app.arrow.ArrowGen
import com.minipuzzle.app.arrow.ArrowProgress
import com.minipuzzle.app.arrow.ArrowRules
import com.minipuzzle.app.arrow.ArrowSave
import com.minipuzzle.app.arrow.ArrowState
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.oneline.OneLineGen
import com.minipuzzle.app.oneline.OneLineProgress
import com.minipuzzle.app.oneline.OneLinePuzzle
import com.minipuzzle.app.oneline.OneLineSave
import com.minipuzzle.app.oneline.OneLineState
import com.minipuzzle.app.parking.ParkState
import com.minipuzzle.app.parking.ParkingGen
import com.minipuzzle.app.parking.ParkingRules
import com.minipuzzle.app.parking.ParkingSave
import com.minipuzzle.app.sokoban.SokobanRules
import com.minipuzzle.app.sokoban.SokobanSave
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import kotlin.random.Random

/** "이어서 하기": each grid game's progress survives an encode → JSON text → decode round trip. */
class GridSaveTest {
    private fun roundTrip(o: JSONObject) = JSONObject(o.toString())

    @Test
    fun sokobanRoundTrip() {
        val rows = listOf("#######", "#@ $ .#", "# $  .#", "#######")
        val (lv, initial) = SokobanRules.parse(rows)
        var s = initial
        for (d in listOf(1, 2, 1, 0, 1)) s = SokobanRules.move(lv, s, d) ?: s
        assertEquals(s, SokobanSave.decode(roundTrip(SokobanSave.encode(s)), lv, initial))
        // a box count that does not match the puzzle is refused
        val bad = SokobanSave.encode(s).put("boxes", org.json.JSONArray(listOf(s.boxes.first())))
        assertNull(runCatching { SokobanSave.decode(bad, lv, initial) }.getOrNull())
    }

    @Test
    fun parkingRoundTrip() {
        val rnd = Random(3)
        for (level in Level.entries) {
            val data = ParkingGen.generate(level, rnd)
            val w = data.getInt("w")
            val h = data.getInt("h")
            val all = ParkingRules.parseCars(data)
            var s = ParkState(all)
            // drive a few cars, some of them out of the lot
            repeat(6) {
                val car = s.cars.firstOrNull { c -> ParkingRules.move(w, h, s, c.id, c.front) != null } ?: return@repeat
                s = ParkingRules.move(w, h, s, car.id, car.front)!!
            }
            assertEquals(s, ParkingSave.decode(roundTrip(ParkingSave.encode(s)), w, h, all))
        }
    }

    @Test
    fun arrowRoundTrip() {
        val rnd = Random(4)
        for (level in Level.entries) {
            val data = ArrowGen.generate(level, rnd)
            val arrows = ArrowRules.parse(data)
            val alive = arrows.map { it.id }.filter { it % 3 != 0 }.toSet()
            val p = ArrowProgress(ArrowState(alive, moves = 7), mistakes = 2, hints = 1)
            assertEquals(p, ArrowSave.decode(roundTrip(ArrowSave.encode(p)), arrows))
        }
    }

    @Test
    fun oneLineRoundTrip() {
        val rnd = Random(6)
        for (level in Level.entries) {
            val puzzle = OneLinePuzzle.fromJson(OneLineGen.generate(level, rnd))
            val p = OneLineProgress(OneLineState(puzzle.solution.take(puzzle.solution.size / 2)), hints = 3)
            assertEquals(p, OneLineSave.decode(roundTrip(OneLineSave.encode(p)), puzzle))
            // a path that jumps between tiles is refused
            val jumpy = OneLineSave.encode(OneLineProgress(OneLineState(listOf(puzzle.start, puzzle.solution.last())), 0))
            if (!puzzle.adjacent(puzzle.start, puzzle.solution.last())) {
                assertNull(runCatching { OneLineSave.decode(jumpy, puzzle) }.getOrNull())
            }
        }
    }
}
