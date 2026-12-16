package com.minipuzzle.app

import com.minipuzzle.app.balance.BalanceLogic
import com.minipuzzle.app.balance.BalanceSolver
import com.minipuzzle.app.balance.BalanceStages
import com.minipuzzle.app.balance.Fake
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

class BalanceTest {
    private val stages = BalanceStages.parse(File("src/main/assets/balance_stages.json").readText()).second

    @Test
    fun everyStageNeedsExactlyItsMaxWeighings() {
        assertEquals(15, stages.size)
        for (s in stages) {
            val start = BalanceLogic.state(s.initialCandidates(), s)
            assertTrue("stage ${s.stage} should be solvable in ${s.maxWeighings}", BalanceSolver.solvable(start, s.maxWeighings, s.findOnly))
            assertFalse("stage ${s.stage} should not be solvable in ${s.maxWeighings - 1}", BalanceSolver.solvable(start, s.maxWeighings - 1, s.findOnly))
        }
    }

    @Test
    fun classicTwelveCoinStrategyAlwaysPinsTheCoin() {
        val s = stages.first { it.stage == 11 }
        // coins are 0-based here: "1~4 대 5~8" is 0..3 vs 4..7
        repeat(50) { seed ->
            val rnd = Random(seed)
            var c = s.initialCandidates()
            val (r1, c1) = BalanceLogic.weigh(c, listOf(0, 1, 2, 3), listOf(4, 5, 6, 7), s, 2, rnd)
            c = c1
            if (r1 == 0) {
                val (r2, c2) = BalanceLogic.weigh(c, listOf(8, 9, 10), listOf(0, 1, 2), s, 1, rnd)
                c = c2
                c = when (r2) {
                    0 -> BalanceLogic.weigh(c, listOf(11), listOf(0), s, 0, rnd).second
                    else -> BalanceLogic.weigh(c, listOf(8), listOf(9), s, 0, rnd).second
                }
            } else {
                // mirror so that "left heavier" is the case handled below
                val m = if (r1 == 1) 1 else -1
                val (r2, c2) = BalanceLogic.weigh(c, listOf(0, 1, 4), listOf(2, 5, 8), s, 1, rnd)
                c = c2
                c = when (r2 * m) {
                    0 -> BalanceLogic.weigh(c, listOf(6), listOf(7), s, 0, rnd).second
                    1 -> BalanceLogic.weigh(c, listOf(0), listOf(1), s, 0, rnd).second
                    else -> BalanceLogic.weigh(c, listOf(2), listOf(8), s, 0, rnd).second
                }
            }
            assertEquals("seed $seed left $c", 1, c.size)
        }
    }

    @Test
    fun weighingKeepsOnlyConsistentCandidates() {
        val s = stages.first { it.stage == 8 }
        val (r, c) = BalanceLogic.weigh(s.initialCandidates(), listOf(0), listOf(1), s, 1)
        assertTrue(c.isNotEmpty())
        assertTrue(c.all { BalanceLogic.outcome(it, listOf(0), listOf(1)) == r })
        assertTrue(c.all { it in s.initialCandidates() })
        assertFalse(c.contains(Fake(5, 1)))
    }
}
