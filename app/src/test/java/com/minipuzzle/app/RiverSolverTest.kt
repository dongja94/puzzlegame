package com.minipuzzle.app

import com.minipuzzle.app.river.CrossMode
import com.minipuzzle.app.river.RiverPuzzles
import com.minipuzzle.app.river.RiverSolver
import org.junit.Assert.assertEquals
import org.junit.Test

class RiverSolverTest {
    @Test
    fun everyPuzzleMatchesItsKnownOptimum() {
        val report = StringBuilder()
        var failures = 0
        for (p in RiverPuzzles.all) {
            val sol = RiverSolver.optimum(p)
            val actual = sol?.let { if (p.mode == CrossMode.BRIDGE) it.cost else it.moves }
            val ok = actual == p.expected
            if (!ok) failures++
            report.appendLine("%-12s expected=%-5s actual=%-5s %s".format(p.id, p.expected, actual, if (ok) "OK" else "MISMATCH"))
        }
        println(report)
        assertEquals(report.toString(), 0, failures)
    }

    @Test
    fun solutionReplaysWithoutViolations() {
        for (p in RiverPuzzles.all) {
            val sol = RiverSolver.optimum(p) ?: continue
            var mask = 0
            var right = false
            for (g in sol.steps) {
                assertEquals(null, p.boatProblem(g))
                assertEquals(null, p.violation(mask, g))
                mask = mask xor g
                right = !right
            }
            assertEquals(p.full, mask)
        }
    }
}
