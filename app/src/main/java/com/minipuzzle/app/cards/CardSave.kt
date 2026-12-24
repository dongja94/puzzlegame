package com.minipuzzle.app.cards

import org.json.JSONArray
import org.json.JSONObject

// Progress for "이어서 하기" in the card games: every pile of the rules state, written as card codes
// ("S10", "H1"; a face-down card ends in "*", an empty slot is "").

private fun Card.code() = "${suit.name}$rank"
private fun PCard.code() = if (up) card.code() else card.code() + "*"
private fun parsePCard(s: String) = if (s.endsWith("*")) PCard(Card.parse(s.dropLast(1)), false) else PCard(Card.parse(s), true)

private fun cardsJson(cards: List<Card>) = JSONArray(cards.map { it.code() })
private fun slotsJson(cards: List<Card?>) = JSONArray(cards.map { it?.code() ?: "" })
private fun pColumnsJson(cols: List<List<PCard>>) = JSONArray(cols.map { col -> JSONArray(col.map { it.code() }) })
private fun intsJson(v: List<Int>) = JSONArray(v)

private fun JSONArray.strings() = (0 until length()).map { getString(it) }
private fun JSONArray.slots(): List<Card?> = strings().map { if (it.isEmpty()) null else Card.parse(it) }
private fun JSONArray.ints() = (0 until length()).map { getInt(it) }
private fun JSONArray.pColumns(): List<List<PCard>> = (0 until length()).map { getJSONArray(it).strings().map(::parsePCard) }

internal object KlondikeSave {
    fun encode(s: KlondikeState): JSONObject = JSONObject()
        .put("tableau", pColumnsJson(s.tableau))
        .put("stock", cardsJson(s.stock))
        .put("waste", cardsJson(s.waste))
        .put("foundations", intsJson(s.foundations))
        .put("drawCount", s.drawCount)
        .put("maxPasses", s.maxPasses)
        .put("pass", s.pass)
        .put("moves", s.moves)

    fun decode(o: JSONObject): KlondikeState {
        val s = KlondikeState(
            tableau = o.getJSONArray("tableau").pColumns(),
            stock = o.getJSONArray("stock").toCards(),
            waste = o.getJSONArray("waste").toCards(),
            foundations = o.getJSONArray("foundations").ints(),
            drawCount = o.getInt("drawCount"),
            maxPasses = o.getInt("maxPasses"),
            pass = o.getInt("pass"),
            moves = o.getInt("moves"),
        )
        require(s.tableau.size == 7 && s.foundations.size == 4)
        require(s.tableau.sumOf { it.size } + s.stock.size + s.waste.size + s.foundations.sum() == 52)
        return s
    }
}

internal object SpiderSave {
    fun encode(s: SpiderState): JSONObject = JSONObject()
        .put("tableau", pColumnsJson(s.tableau))
        .put("stock", cardsJson(s.stock))
        .put("completed", JSONArray(s.completed.map { it.name }))
        .put("moves", s.moves)

    fun decode(o: JSONObject): SpiderState {
        val s = SpiderState(
            tableau = o.getJSONArray("tableau").pColumns(),
            stock = o.getJSONArray("stock").toCards(),
            completed = o.getJSONArray("completed").strings().map { Suit.valueOf(it) },
            moves = o.getInt("moves"),
        )
        require(s.tableau.size == 10)
        require(s.tableau.sumOf { it.size } + s.stock.size + s.completed.size * 13 == 104)
        return s
    }
}

internal object FreeCellSave {
    fun encode(s: FreeCellState): JSONObject = JSONObject()
        .put("tableau", JSONArray(s.tableau.map { cardsJson(it) }))
        .put("cells", slotsJson(s.cells))
        .put("foundations", intsJson(s.foundations))
        .put("moves", s.moves)

    fun decode(o: JSONObject): FreeCellState {
        val s = FreeCellState(
            tableau = o.getJSONArray("tableau").toCardColumns(),
            cells = o.getJSONArray("cells").slots(),
            foundations = o.getJSONArray("foundations").ints(),
            moves = o.getInt("moves"),
        )
        require(s.tableau.size == 8 && s.foundations.size == 4)
        require(s.tableau.sumOf { it.size } + s.cells.count { it != null } + s.foundations.sum() == 52)
        return s
    }
}

internal object PyramidSave {
    fun encode(s: PyramidState): JSONObject = JSONObject()
        .put("pyramid", slotsJson(s.pyramid))
        .put("stock", cardsJson(s.stock))
        .put("waste", cardsJson(s.waste))
        .put("maxPasses", s.maxPasses)
        .put("pass", s.pass)
        .put("moves", s.moves)

    fun decode(o: JSONObject): PyramidState {
        val s = PyramidState(
            pyramid = o.getJSONArray("pyramid").slots(),
            stock = o.getJSONArray("stock").toCards(),
            waste = o.getJSONArray("waste").toCards(),
            maxPasses = o.getInt("maxPasses"),
            pass = o.getInt("pass"),
            moves = o.getInt("moves"),
        )
        require(s.pyramid.size == 28)
        return s
    }
}

internal object TriPeaksSave {
    fun encode(s: TriPeaksState): JSONObject = JSONObject()
        .put("tableau", slotsJson(s.tableau))
        .put("stock", cardsJson(s.stock))
        .put("waste", cardsJson(s.waste))
        .put("wrap", s.wrap)
        .put("streak", s.streak)
        .put("bestStreak", s.bestStreak)
        .put("moves", s.moves)

    fun decode(o: JSONObject): TriPeaksState {
        val s = TriPeaksState(
            tableau = o.getJSONArray("tableau").slots(),
            stock = o.getJSONArray("stock").toCards(),
            waste = o.getJSONArray("waste").toCards(),
            wrap = o.getBoolean("wrap"),
            streak = o.getInt("streak"),
            bestStreak = o.getInt("bestStreak"),
            moves = o.getInt("moves"),
        )
        require(s.tableau.size == 28 && s.waste.isNotEmpty())
        return s
    }
}
