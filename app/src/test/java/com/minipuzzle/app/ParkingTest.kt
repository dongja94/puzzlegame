package com.minipuzzle.app

import com.minipuzzle.app.core.Level
import com.minipuzzle.app.parking.ParkingGen
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/**
 * Generates puzzles for the three "exit" games and checks each one with an independent solver
 * that only reads the JSON (it does not reuse the games' own rule code).
 */
class ParkingTest {
    private val dx = intArrayOf(0, 1, 0, -1)
    private val dy = intArrayOf(-1, 0, 1, 0)

    // ---------- parking ----------

    private class PCar(val cells: List<Pair<Int, Int>>, val dirs: List<Pair<Int, Int>>)

    private fun parkingSolvable(data: JSONObject): Boolean {
        val w = data.getInt("w")
        val h = data.getInt("h")
        val a = data.getJSONArray("cars")
        val cars = (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            val x = o.getInt("x")
            val y = o.getInt("y")
            val len = o.getInt("len")
            val hor = o.getBoolean("h")
            val cells = (0 until len).map { if (hor) (x + it) to y else x to (y + it) }
            PCar(cells, if (hor) listOf(1 to 0, -1 to 0) else listOf(0 to 1, 0 to -1))
        }.toMutableList()
        // sanity: inside the lot, no overlaps
        val all = cars.flatMap { it.cells }
        assertTrue("cars overlap", all.size == all.toSet().size)
        assertTrue("car outside lot", all.all { (x, y) -> x in 0 until w && y in 0 until h })
        // driving a car out only frees space, so removing any car that can leave is always safe
        while (cars.isNotEmpty()) {
            val occ = cars.flatMap { it.cells }.toSet()
            val out = cars.firstOrNull { car ->
                car.dirs.any { (ddx, ddy) ->
                    // walk from every cell of the car; the path is clear if no other car is in the way
                    car.cells.all { (cx, cy) ->
                        var x = cx + ddx
                        var y = cy + ddy
                        var ok = true
                        while (x in 0 until w && y in 0 until h) {
                            if ((x to y) in occ && (x to y) !in car.cells) { ok = false; break }
                            x += ddx
                            y += ddy
                        }
                        ok
                    }
                }
            } ?: return false
            cars.remove(out)
        }
        return true
    }

    @Test
    fun parkingLotsCanBeEmptied() {
        val rnd = Random(11)
        for (level in Level.entries) repeat(6) {
            val data = ParkingGen.generate(level, rnd)
            val n = data.getJSONArray("cars").length()
            assertTrue("$level: too few cars ($n)", n >= data.getInt("w") + 2)
            assertTrue("$level: parking lot not solvable\n$data", parkingSolvable(data))
        }
    }

    // ---------- arrows ----------
}
