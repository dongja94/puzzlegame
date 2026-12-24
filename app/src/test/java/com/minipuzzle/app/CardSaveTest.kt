package com.minipuzzle.app

import com.minipuzzle.app.cards.Card
import com.minipuzzle.app.cards.FreeCellRules
import com.minipuzzle.app.cards.FreeCellSave
import com.minipuzzle.app.cards.KlondikeRules
import com.minipuzzle.app.cards.KlondikeSave
import com.minipuzzle.app.cards.PyramidRules
import com.minipuzzle.app.cards.PyramidSave
import com.minipuzzle.app.cards.SpiderRules
import com.minipuzzle.app.cards.SpiderSave
import com.minipuzzle.app.cards.Suit
import com.minipuzzle.app.cards.TriPeaksRules
import com.minipuzzle.app.cards.TriPeaksSave
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import kotlin.random.Random

/** Each card game's progress survives an encode → JSON text → decode round trip unchanged. */
class CardSaveTest {
    private fun deck(copies: Int = 1): List<String> =
        List(copies) { Suit.entries.flatMap { s -> (1..13).map { "${s.name}$it" } } }.flatten().shuffled(Random(7))

    private fun arr(codes: List<String>) = JSONArray(codes)
    private fun cols(codes: List<String>, sizes: List<Int>): JSONArray {
        var at = 0
        return JSONArray(sizes.map { n -> arr(codes.subList(at, at + n)).also { at += n } })
    }

    /** Through text, as it is stored in SharedPreferences. */
    private fun text(o: JSONObject) = JSONObject(o.toString())

    @Test
    fun klondike() {
        val d = deck()
        val puzzle = JSONObject()
            .put("tableau", cols(d, (1..7).toList()))
            .put("stock", arr(d.drop(28)))
            .put("drawCount", 3)
            .put("maxPasses", 2)
        val s = KlondikeRules.draw(KlondikeRules.fromJson(puzzle))
        assertNotNull(s)
        assertEquals(s, KlondikeSave.decode(text(KlondikeSave.encode(s!!))))
    }

    @Test
    fun spider() {
        val d = deck(2)
        val puzzle = JSONObject()
            .put("tableau", cols(d, List(10) { if (it < 4) 6 else 5 }))
            .put("stock", arr(d.drop(54)))
        val s0 = SpiderRules.fromJson(puzzle)
        val s = SpiderRules.deal(s0)!!.copy(moves = 4)
        assertEquals(s, SpiderSave.decode(text(SpiderSave.encode(s))))
    }

    @Test
    fun freecell() {
        val d = deck()
        val puzzle = JSONObject().put("tableau", cols(d, List(8) { if (it < 4) 7 else 6 })).put("freeCells", 3)
        val s0 = FreeCellRules.fromJson(puzzle)
        // move the top of column 0 into the first free cell
        val top = s0.tableau[0].last()
        val s = s0.copy(
            tableau = s0.tableau.mapIndexed { i, c -> if (i == 0) c.dropLast(1) else c },
            cells = listOf(top, null, null),
            moves = 1,
        )
        assertEquals(s, FreeCellSave.decode(text(FreeCellSave.encode(s))))
    }

    @Test
    fun pyramid() {
        val d = deck()
        val puzzle = JSONObject().put("pyramid", arr(d.take(28))).put("stock", arr(d.drop(28))).put("maxPasses", 3)
        val s0 = PyramidRules.draw(PyramidRules.fromJson(puzzle))!!
        val s = s0.copy(pyramid = s0.pyramid.mapIndexed { i, c -> if (i >= 21) null else c }, moves = 2)
        assertEquals(s, PyramidSave.decode(text(PyramidSave.encode(s))))
    }

    @Test
    fun tripeaks() {
        val d = deck()
        val puzzle = JSONObject().put("tableau", arr(d.take(28))).put("stock", arr(d.drop(28))).put("wrap", true)
        val s0 = TriPeaksRules.fromJson(puzzle)
        val s = s0.copy(
            tableau = s0.tableau.mapIndexed { i, c: Card? -> if (i == 20) null else c },
            streak = 1, bestStreak = 3, moves = 5,
        )
        assertEquals(s, TriPeaksSave.decode(text(TriPeaksSave.encode(s))))
    }
}
