package com.minipuzzle.app

import com.minipuzzle.app.core.RecordMerge
import org.junit.Assert.assertEquals
import org.junit.Test

class RecordMergeTest {
    @Test
    fun sentDeltasAreClearedAndServerTotalsWin() {
        val r = RecordMerge.merge(
            pendingNow = mapOf("sudoku_easy" to 2),
            sent = mapOf("sudoku_easy" to 2),
            serverTotals = mapOf("sudoku_easy" to 7, "river_fwgc" to 1),
        )
        assertEquals(emptyMap<String, Int>(), r.pending)
        assertEquals(mapOf("sudoku_easy" to 7, "river_fwgc" to 1), r.wins)
    }

    @Test
    fun clearsDuringTheRequestStayPendingAndShowOnTop() {
        // 2 were sent; one more clear happened while the request was in flight
        val r = RecordMerge.merge(
            pendingNow = mapOf("sudoku_easy" to 3, "balance_s1" to 1),
            sent = mapOf("sudoku_easy" to 2),
            serverTotals = mapOf("sudoku_easy" to 5),
        )
        assertEquals(mapOf("sudoku_easy" to 1, "balance_s1" to 1), r.pending)
        assertEquals(mapOf("sudoku_easy" to 6, "balance_s1" to 1), r.wins)
    }

    @Test
    fun keysTheAccountLacksAreDroppedWhenNothingIsPending() {
        val r = RecordMerge.merge(emptyMap(), emptyMap(), mapOf("klondike_hard" to 1))
        assertEquals(mapOf("klondike_hard" to 1), r.wins)
        assertEquals(emptyMap<String, Int>(), r.pending)
    }
}
