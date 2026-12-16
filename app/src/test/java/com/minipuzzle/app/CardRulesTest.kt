package com.minipuzzle.app

import com.minipuzzle.app.cards.Card
import com.minipuzzle.app.cards.FreeCellRules
import com.minipuzzle.app.cards.FreeCellState
import com.minipuzzle.app.cards.KSel
import com.minipuzzle.app.cards.KlondikeRules
import com.minipuzzle.app.cards.KlondikeState
import com.minipuzzle.app.cards.PCard
import com.minipuzzle.app.cards.PyramidRules
import com.minipuzzle.app.cards.SpiderRules
import com.minipuzzle.app.cards.SpiderState
import com.minipuzzle.app.cards.Suit
import com.minipuzzle.app.cards.TriPeaksRules
import com.minipuzzle.app.sokoban.SokobanRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CardRulesTest {
    private fun c(code: String) = Card.parse(code)

    @Test
    fun spiderCompletesASuitRun() {
        // column 0: K..2 of spades, column 1: ace of spades → moving the ace completes the run
        val run = (13 downTo 2).map { PCard(Card(Suit.S, it), true) }
        val tableau = List(10) { i ->
            when (i) {
                0 -> listOf(PCard(c("H5"), false)) + run
                1 -> listOf(PCard(c("S1"), true))
                else -> listOf(PCard(c("H9"), true))
            }
        }
        val s = SpiderRules.move(SpiderState(tableau, emptyList()), 1, 0, 0)
        assertNotNull(s)
        assertEquals(listOf(Suit.S), s!!.completed)
        assertEquals(listOf(PCard(c("H5"), true)), s.tableau[0]) // removed and flipped
    }

    @Test
    fun spiderRejectsMixedSuitRun() {
        val col = listOf(PCard(c("S9"), true), PCard(c("H8"), true))
        assertTrue(!SpiderRules.isRun(col, 0))
        assertTrue(SpiderRules.isRun(col, 1))
    }

    @Test
    fun freecellSupermoveLimit() {
        val empty = FreeCellState(List(8) { listOf(c("S13")) }, listOf(null, null, null, null), List(4) { 0 })
        assertEquals(5, FreeCellRules.maxMovable(empty, toEmpty = false))
        val oneEmptyCol = empty.copy(tableau = empty.tableau.mapIndexed { i, col -> if (i == 0) emptyList() else col })
        assertEquals(10, FreeCellRules.maxMovable(oneEmptyCol, toEmpty = false))
        assertEquals(5, FreeCellRules.maxMovable(oneEmptyCol, toEmpty = true))
    }

    @Test
    fun klondikeKingOnlyOnEmptyAndFlipsAfterMove() {
        val s = KlondikeState(
            tableau = listOf(listOf(PCard(c("H2"), false), PCard(c("S13"), true))) + List(6) { emptyList() },
            stock = emptyList(), waste = emptyList(), foundations = List(4) { 0 }, drawCount = 1, maxPasses = 0,
        )
        val moved = KlondikeRules.toTableau(s, KSel.Tab(0, 1), 1)
        assertNotNull(moved)
        assertEquals(PCard(c("H2"), true), moved!!.tableau[0].single())
        val queen = s.copy(tableau = listOf(listOf(PCard(c("S12"), true))) + List(6) { emptyList() })
        assertNull(KlondikeRules.toTableau(queen, KSel.Tab(0, 0), 1))
    }

    @Test
    fun klondikeDrawThreeAndRecycle() {
        val s = KlondikeState(List(7) { emptyList() }, listOf(c("S1"), c("S2"), c("S3"), c("S4")), emptyList(), List(4) { 0 }, 3, 0)
        val d1 = KlondikeRules.draw(s)!!
        assertEquals(listOf(c("S4"), c("S3"), c("S2")), d1.waste)
        val d2 = KlondikeRules.draw(d1)!!
        val recycled = KlondikeRules.draw(d2)!!
        assertEquals(4, recycled.stock.size)
        assertEquals(c("S4"), recycled.stock.last()) // same order as the start
    }

    @Test
    fun triPeaksCoverMapMatchesServer() {
        // same table as server/lib/cards.js TRI_COVER
        assertEquals(listOf(3, 4), TriPeaksRules.COVER[0])
        assertEquals(listOf(7, 8), TriPeaksRules.COVER[2])
        assertEquals(listOf(12, 13), TriPeaksRules.COVER[5])
        assertEquals(listOf(16, 17), TriPeaksRules.COVER[8])
        assertEquals(listOf(26, 27), TriPeaksRules.COVER[17])
        assertTrue(TriPeaksRules.COVER.drop(18).all { it.isEmpty() })
    }

    @Test
    fun pyramidChildren() {
        assertEquals(listOf(1, 2), PyramidRules.children(0))
        assertEquals(listOf(4, 5), PyramidRules.children(2))
        assertEquals(listOf(27 - 6, 27 - 5), PyramidRules.children(15))
        assertTrue(PyramidRules.children(27).isEmpty())
    }

    @Test
    fun sokobanPushesAndBlocks() {
        val (lv, s0) = SokobanRules.parse(listOf("#######", "#@$ $.#", "#######"))
        val s1 = SokobanRules.move(lv, s0, 1)!!
        assertEquals(1, s1.pushes)
        assertNull(SokobanRules.move(lv, s1, 1)) // two boxes in a row cannot be pushed
    }
}
