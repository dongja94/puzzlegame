package com.minipuzzle.app.balance

import android.content.Context
import org.json.JSONObject
import kotlin.random.Random

/** What the player knows about the odd coin. */
enum class OddType { HEAVY, LIGHT, UNKNOWN }

/** One possible answer: the odd coin and whether it is heavier (+1) or lighter (-1). */
data class Fake(val coin: Int, val sign: Int)

/** A finished weighing. [result]: 1 = left side heavier, -1 = right side heavier, 0 = balanced. */
data class Weighing(val left: List<Int>, val right: List<Int>, val result: Int)

data class BalanceStage(
    val stage: Int,
    val difficulty: String,
    val coins: Int,
    val oddType: OddType,
    /** goal == "findAndType": the player must also say heavier or lighter. */
    val findAndType: Boolean,
    val referenceCoins: Int,
    val maxWeighings: Int,
    val prompt: String,
    val hint: String,
    val solution: String,
) {
    val id: String get() = "stage$stage"

    /** Coins on the table: suspects 0 until [coins], then the reference coins. */
    val total: Int get() = coins + referenceCoins

    fun isReference(i: Int) = i >= coins

    /** The answer must include heavier/lighter (only when the player was not told the type). */
    val needsType: Boolean get() = oddType == OddType.UNKNOWN && findAndType

    /** For the solver: only the coin has to be identified, not its type. */
    val findOnly: Boolean get() = oddType == OddType.UNKNOWN && !findAndType

    fun initialCandidates(): Set<Fake> = (0 until coins).flatMap { i ->
        when (oddType) {
            OddType.HEAVY -> listOf(Fake(i, 1))
            OddType.LIGHT -> listOf(Fake(i, -1))
            OddType.UNKNOWN -> listOf(Fake(i, 1), Fake(i, -1))
        }
    }.toSet()

    val rules: List<String>
        get() = buildList {
            add(
                when (oddType) {
                    OddType.HEAVY -> "가짜 금화 1개는 진짜보다 무거워요."
                    OddType.LIGHT -> "가짜 금화 1개는 진짜보다 가벼워요."
                    OddType.UNKNOWN -> "가짜 금화 1개가 있지만, 무거운지 가벼운지는 몰라요."
                },
            )
            add(if (needsType) "어느 금화가 가짜인지와 함께, 무거운지 가벼운지도 맞혀야 해요." else "어느 금화가 가짜인지만 맞히면 돼요.")
            if (referenceCoins > 0) add("'기준' 금화 ${referenceCoins}개는 진짜인 게 확실해요.")
            add("저울은 ${maxWeighings}번까지 쓸 수 있어요. 양쪽 접시에 같은 개수를 올려야 비교할 수 있어요.")
            add("찍으면 안 돼요! 저울 결과만으로 확실히 알 수 있을 때 맞혀야 정답이에요.")
        }
}

object BalanceStages {
    private const val ASSET = "balance_stages.json"

    @Volatile private var cache: Pair<String, List<BalanceStage>>? = null

    fun title(context: Context): String = load(context).first
    fun all(context: Context): List<BalanceStage> = load(context).second
    fun byId(context: Context, id: String): BalanceStage = all(context).first { it.id == id }

    private fun load(context: Context): Pair<String, List<BalanceStage>> =
        cache ?: parse(context.assets.open(ASSET).bufferedReader().use { it.readText() }).also { cache = it }

    fun parse(json: String): Pair<String, List<BalanceStage>> {
        val root = JSONObject(json)
        val arr = root.getJSONArray("stages")
        val stages = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            BalanceStage(
                stage = o.getInt("stage"),
                difficulty = o.getString("difficulty"),
                coins = o.getInt("coins"),
                oddType = when (o.getString("oddType")) {
                    "heavy" -> OddType.HEAVY
                    "light" -> OddType.LIGHT
                    else -> OddType.UNKNOWN
                },
                findAndType = o.getString("goal") == "findAndType",
                referenceCoins = o.optInt("referenceCoins", 0),
                maxWeighings = o.getInt("maxWeighings"),
                prompt = o.getString("prompt"),
                hint = o.optString("hint"),
                solution = o.optString("solution"),
            )
        }.sortedBy { it.stage }
        return root.optString("title", "천칭저울 탐정") to stages
    }
}

object BalanceLogic {
    /** Which way the scale tips if [f] is the odd coin. Both pans must hold the same number of coins. */
    fun outcome(f: Fake, left: Collection<Int>, right: Collection<Int>): Int = when (f.coin) {
        in left -> f.sign
        in right -> -f.sign
        else -> 0
    }

    /** The player's knowledge as solver counts (unknown, maybe-heavy, maybe-light, known genuine). */
    fun state(cands: Set<Fake>, stage: BalanceStage): BalanceSolver.St {
        var u = 0
        var h = 0
        var l = 0
        val heavy = cands.filter { it.sign > 0 }.map { it.coin }.toSet()
        val light = cands.filter { it.sign < 0 }.map { it.coin }.toSet()
        for (i in 0 until stage.coins) {
            val ph = i in heavy
            val pl = i in light
            when {
                ph && pl -> u++
                ph -> h++
                pl -> l++
            }
        }
        return BalanceSolver.St(u, h, l, stage.total - u - h - l)
    }

    /**
     * Weighs [left] against [right]. The odd coin is not fixed in advance: the scale answers so the
     * player is left with the hardest position that still agrees with every earlier result, so only
     * real deduction wins (never a lucky guess). Returns the result and the remaining candidates.
     */
    fun weigh(
        cands: Set<Fake>,
        left: Collection<Int>,
        right: Collection<Int>,
        stage: BalanceStage,
        weighingsLeft: Int,
        random: Random = Random.Default,
    ): Pair<Int, Set<Fake>> {
        val groups = cands.groupBy { outcome(it, left, right) }.entries.shuffled(random)
        val worst = groups.sortedWith(
            compareBy<Map.Entry<Int, List<Fake>>> {
                // prefer a branch the player can no longer solve, then the one that keeps the most options open
                if (BalanceSolver.solvable(state(it.value.toSet(), stage), weighingsLeft, stage.findOnly)) 1 else 0
            }.thenByDescending { e -> e.value.map { it.coin }.distinct().size }
                .thenByDescending { it.value.size },
        ).first()
        return worst.key to worst.value.toSet()
    }
}

/**
 * Exact solver on the classic counting abstraction: coins are only distinguished by what is known
 * about them (could be heavy or light / only heavy / only light / surely genuine).
 */
object BalanceSolver {
    data class St(val u: Int, val h: Int, val l: Int, val g: Int)

    private val memo = HashMap<Long, Boolean>()

    /** The answer is certain: one candidate left (or, when only the coin matters, one suspect coin). */
    fun done(s: St, findOnly: Boolean) = if (findOnly) s.u + s.h + s.l <= 1 else 2 * s.u + s.h + s.l <= 1

    @Synchronized
    fun solvable(s: St, k: Int, findOnly: Boolean): Boolean {
        if (done(s, findOnly)) return true
        if (k <= 0) return false
        val cands = 2 * s.u + s.h + s.l
        var pow = 1
        repeat(k) { pow *= 3 }
        if (cands > (if (findOnly) 2 * pow else pow)) return false
        val g = minOf(s.g, s.u + s.h + s.l) // extra genuine coins never help
        val key = (((s.u * 128L + s.h) * 128L + s.l) * 128L + g) * 16L * 2L + k * 2L + (if (findOnly) 1 else 0)
        memo[key]?.let { return it }
        val r = moves(St(s.u, s.h, s.l, g)).any { m -> outcomes(St(s.u, s.h, s.l, g), m).all { solvable(it, k - 1, findOnly) } }
        memo[key] = r
        return r
    }

    /** Coin counts per category on each pan. */
    data class Move(val lu: Int, val lh: Int, val ll: Int, val lg: Int, val ru: Int, val rh: Int, val rl: Int, val rg: Int)

    private fun moves(s: St): Sequence<Move> = sequence {
        for (lu in 0..s.u) for (ru in 0..s.u - lu)
            for (lh in 0..s.h) for (rh in 0..s.h - lh)
                for (ll in 0..s.l) for (rl in 0..s.l - ll) {
                    val a = lu + lh + ll
                    val b = ru + rh + rl
                    if (a + b == 0) continue
                    val diff = a - b
                    if (kotlin.math.abs(diff) > s.g) continue
                    yield(Move(lu, lh, ll, if (diff < 0) -diff else 0, ru, rh, rl, if (diff > 0) diff else 0))
                }
    }

    /** States after each possible result (results that no candidate can produce are left out). */
    private fun outcomes(s: St, m: Move): List<St> {
        val onScale = m.lu + m.lh + m.ll + m.ru + m.rh + m.rl
        val off = St(s.u - m.lu - m.ru, s.h - m.lh - m.rh, s.l - m.ll - m.rl, s.g + onScale)
        val leftDown = St(0, m.lu + m.lh, m.ru + m.rl, s.g + (s.u + s.h + s.l - m.lu - m.lh - m.ru - m.rl))
        val rightDown = St(0, m.ru + m.rh, m.lu + m.ll, s.g + (s.u + s.h + s.l - m.ru - m.rh - m.lu - m.ll))
        return listOf(off, leftDown, rightDown).filter { 2 * it.u + it.h + it.l > 0 }
    }
}
