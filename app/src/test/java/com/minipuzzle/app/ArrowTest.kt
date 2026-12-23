package com.minipuzzle.app

import com.minipuzzle.app.arrow.ArrowGen
import com.minipuzzle.app.core.Level
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class ArrowTest {
    private class Line(val cells: List<Pair<Int, Int>>, val dx: Int, val dy: Int)

    private fun lines(data: JSONObject): List<Line> {
        val w = data.getInt("w")
        val a = data.getJSONArray("arrows")
        return (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            val cs = o.getJSONArray("cells")
            val d = o.getInt("d")
            Line((0 until cs.length()).map { cs.getInt(it) % w to cs.getInt(it) / w }, intArrayOf(0, 1, 0, -1)[d], intArrayOf(-1, 0, 1, 0)[d])
        }
    }

    /** Greedy: removing a line never blocks another, so this decides solvability exactly. */
    private fun solvable(w: Int, h: Int, ls: List<Line>): Boolean {
        val left = ls.toMutableList()
        while (left.isNotEmpty()) {
            val taken = left.flatMap { it.cells }.toSet()
            val free = left.firstOrNull { l ->
                var (x, y) = l.cells.last()
                x += l.dx
                y += l.dy
                var ok = true
                while (x in 0 until w && y in 0 until h) {
                    if ((x to y) in taken) { ok = false; break }
                    x += l.dx
                    y += l.dy
                }
                ok
            } ?: return false
            left.remove(free)
        }
        return true
    }

    @Test
    fun generatedBoardsAreValidDenseAndSolvable() {
        val rnd = Random(7)
        for (level in Level.entries) {
            var fillSum = 0.0
            var freeSum = 0.0
            val runs = 25
            repeat(runs) {
                val t = System.nanoTime()
                val data = ArrowGen.generate(level, rnd)
                val ms = (System.nanoTime() - t) / 1e6
                assertTrue("$level generation too slow: $ms ms", ms < 1500)
                val w = data.getInt("w")
                val h = data.getInt("h")
                val ls = lines(data)
                val seen = HashSet<Pair<Int, Int>>()
                for (l in ls) {
                    assertTrue("line too short", l.cells.size >= 2)
                    for ((x, y) in l.cells) {
                        assertTrue("outside board", x in 0 until w && y in 0 until h)
                        assertTrue("overlap at $x,$y", seen.add(x to y))
                    }
                    for (k in 1 until l.cells.size) {
                        val (ax, ay) = l.cells[k - 1]
                        val (bx, by) = l.cells[k]
                        assertEquals("not adjacent", 1, kotlin.math.abs(ax - bx) + kotlin.math.abs(ay - by))
                    }
                    val (px, py) = l.cells[l.cells.size - 2]
                    val (hx, hy) = l.cells.last()
                    assertEquals("head dir x", hx - px, l.dx)
                    assertEquals("head dir y", hy - py, l.dy)
                }
                assertTrue("$level not solvable", solvable(w, h, ls))
                fillSum += seen.size.toDouble() / (w * h)
                // lines that can leave right away
                val taken = seen
                freeSum += ls.count { l ->
                    var (x, y) = l.cells.last()
                    x += l.dx; y += l.dy
                    var ok = true
                    while (x in 0 until w && y in 0 until h) {
                        if ((x to y) in taken) { ok = false; break }
                        x += l.dx; y += l.dy
                    }
                    ok
                }.toDouble() / ls.size
            }
            val fill = fillSum / runs
            val free = freeSum / runs
            println("$level fill=%.2f startFree=%.2f".format(fill, free))
            assertTrue("$level fill too low: $fill", fill >= 0.85)
            assertTrue("$level too many lines free at start: $free", free <= 0.5)
        }
    }
}
