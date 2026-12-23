package com.minipuzzle.app

import com.minipuzzle.app.core.Level
import com.minipuzzle.app.oneline.OneLineGen
import com.minipuzzle.app.oneline.OneLinePuzzle
import com.minipuzzle.app.oneline.OneLineRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class OneLineTest {
    @Test
    fun generatedSolutionsVisitEveryTileOnce() {
        val rnd = Random(5)
        for (level in Level.entries) {
            val spec = OneLineGen.spec(level)
            repeat(30) {
                val t0 = System.nanoTime()
                val p = OneLinePuzzle.fromJson(OneLineGen.generate(level, rnd))
                val ms = (System.nanoTime() - t0) / 1_000_000
                assertTrue("$level took ${ms}ms", ms < 1500)
                assertEquals(spec.size, p.w)
                assertTrue("$level: ${p.tileCount} tiles", p.tileCount in spec.minTiles..spec.size * spec.size)
                val sol = p.solution
                assertEquals(p.start, sol.first())
                assertEquals(p.tileCount, sol.size)
                assertEquals(sol.size, sol.toSet().size)
                assertTrue(sol.all { p.isTile(it) })
                for (k in 1 until sol.size) assertTrue("$level: step $k not adjacent", p.adjacent(sol[k - 1], sol[k]))
                // the stored solution, drawn through the game's own path model, wins
                var path = listOf(p.start)
                for (c in sol.drop(1)) path = OneLineRules.touch(p, path, c)
                assertTrue(OneLineRules.solved(p, path))
            }
        }
    }

    @Test
    fun pathExtendsRetractsAndCutsBack() {
        // 3x3 board with the centre missing
        val tiles = BooleanArray(9) { it != 4 }
        val p = OneLinePuzzle(3, 3, tiles, 0, listOf(0, 1, 2, 5, 8, 7, 6, 3))
        var path = listOf(0)
        path = OneLineRules.touch(p, path, 1)
        path = OneLineRules.touch(p, path, 2)
        path = OneLineRules.touch(p, path, 5)
        assertEquals(listOf(0, 1, 2, 5), path)
        // not adjacent, a hole, and the end itself: no change
        assertEquals(path, OneLineRules.touch(p, path, 7))
        assertEquals(path, OneLineRules.touch(p, path, 4))
        assertEquals(path, OneLineRules.touch(p, path, 5))
        // stepping back onto the previous tile retracts one step
        assertEquals(listOf(0, 1, 2), OneLineRules.touch(p, path, 2))
        // touching an earlier tile cuts back to it
        assertEquals(listOf(0, 1), OneLineRules.touch(p, path, 1))
        assertEquals(listOf(0), OneLineRules.touch(p, path, 0))
        // agreement with the stored solution
        assertEquals(4, OneLineRules.agreeing(p, path))
        assertEquals(1, OneLineRules.agreeing(p, listOf(0, 3)))
        // a different full path is still a win
        var other = listOf(0)
        for (c in listOf(3, 6, 7, 8, 5, 2, 1)) other = OneLineRules.touch(p, other, c)
        assertTrue(OneLineRules.solved(p, other))
    }
}
