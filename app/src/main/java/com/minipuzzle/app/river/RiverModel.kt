package com.minipuzzle.app.river

import java.util.PriorityQueue

enum class RiverLevel(val label: String) { EASY("쉬움"), NORMAL("보통"), HARD("어려움") }

enum class CrossMode { BOAT, BRIDGE }

data class Entity(
    val name: String,
    val emoji: String,
    val tag: String = "",
    val pair: Int = -1,
    val weight: Int = 0,
    val canRow: Boolean = true,
    val time: Int = 0,
) {
    val label: String
        get() = when {
            time > 0 -> "$name ${time}"
            weight > 0 -> "$name ${weight}kg"
            else -> name
        }
}

class RiverPuzzle(
    val id: String,
    val title: String,
    val level: RiverLevel,
    val story: String,
    val rules: List<String>,
    val entities: List<Entity>,
    val capacity: Int,
    val maxWeight: Int? = null,
    val mode: CrossMode = CrossMode.BOAT,
    val timeLimit: Int? = null,
    val timeUnit: String = "분",
    val rulesOnBoat: Boolean = false,
    val boatRule: ((List<Entity>) -> String?)? = null,
    val groupRule: (List<Entity>) -> String? = { null },
    /** Known optimum from the puzzle list (moves, or time for bridges); null = impossible. Used by tests. */
    val expected: Int?,
) {
    val n get() = entities.size
    val full get() = (1 shl n) - 1
    val startBank get() = if (mode == CrossMode.BRIDGE) "출발 쪽" else "이쪽 강가"
    val endBank get() = if (mode == CrossMode.BRIDGE) "건너편" else "건너편 강가"
    val vehicle get() = if (mode == CrossMode.BRIDGE) "🔦" else "⛵"

    fun members(mask: Int): List<Entity> = entities.filterIndexed { i, _ -> mask and (1 shl i) != 0 }

    /** Structural boat problems: these simply prevent departing. */
    fun boatProblem(group: Int): String? {
        val g = members(group)
        if (g.isEmpty()) return if (mode == CrossMode.BRIDGE) "건널 사람을 골라 주세요" else "배에 아무도 타지 않았어요"
        if (g.size > capacity) return if (mode == CrossMode.BRIDGE) "다리에는 ${capacity}명까지만 올라갈 수 있어요" else "배에는 ${capacity}명(개)까지만 탈 수 있어요"
        if (mode == CrossMode.BOAT && g.none { it.canRow }) return "노를 저을 수 있는 사람이 배에 없어요"
        if (maxWeight != null && g.sumOf { it.weight } > maxWeight) return "무게 초과! (${g.sumOf { it.weight }}kg > ${maxWeight}kg)"
        boatRule?.invoke(g)?.let { return it }
        return null
    }

    /** Rule violations: something bad happens (game over unless undone). */
    fun violation(mask: Int, group: Int): String? {
        if (rulesOnBoat) groupRule(members(group))?.let { return "배 위에서 · $it" }
        val newMask = mask xor group
        groupRule(members(full and newMask.inv()))?.let { return "$startBank · $it" }
        groupRule(members(newMask))?.let { return "$endBank · $it" }
        return null
    }

    fun cost(group: Int): Int = if (mode == CrossMode.BRIDGE) members(group).maxOf { it.time } else 1
}

data class RiverSolution(val steps: List<Int>, val moves: Int, val cost: Int)

object RiverSolver {
    /** Valid groups that can cross from the current side. */
    fun moves(p: RiverPuzzle, mask: Int, boatRight: Boolean): List<Int> {
        val side = if (boatRight) mask else p.full and mask.inv()
        val out = ArrayList<Int>()
        var g = side
        while (g > 0) {
            if (Integer.bitCount(g) <= p.capacity && p.boatProblem(g) == null && p.violation(mask, g) == null) out += g
            g = (g - 1) and side
        }
        return out
    }

    /** Fewest crossings (boat puzzles) or least time (bridge puzzles) from the given state. */
    fun solve(p: RiverPuzzle, startMask: Int = 0, startRight: Boolean = false): RiverSolution? {
        val states = 1 shl (p.n + 1)
        val dist = IntArray(states) { Int.MAX_VALUE }
        val prev = IntArray(states) { -1 }
        val prevGroup = IntArray(states)
        fun key(mask: Int, right: Boolean) = (mask shl 1) or (if (right) 1 else 0)
        val start = key(startMask, startRight)
        dist[start] = 0
        // Dijkstra (BFS when every cost is 1); costs are small so a priority queue is plenty.
        val pq = PriorityQueue<Long>(compareBy { it shr 32 })
        pq.add(start.toLong())
        while (pq.isNotEmpty()) {
            val top = pq.poll()!!
            val d = (top shr 32).toInt()
            val k = (top and 0xffffffffL).toInt()
            if (d > dist[k]) continue
            val mask = k shr 1
            val right = k and 1 == 1
            if (mask == p.full) {
                val steps = ArrayList<Int>()
                var cur = k
                while (cur != start) {
                    steps += prevGroup[cur]
                    cur = prev[cur]
                }
                steps.reverse()
                return RiverSolution(steps, steps.size, d)
            }
            for (g in moves(p, mask, right)) {
                val nk = key(mask xor g, !right)
                val nd = d + p.cost(g)
                if (nd < dist[nk]) {
                    dist[nk] = nd
                    prev[nk] = k
                    prevGroup[nk] = g
                    pq.add((nd.toLong() shl 32) or nk.toLong())
                }
            }
        }
        return null
    }

    /** A puzzle is solvable when a solution exists (and fits within the time limit, if any). */
    fun optimum(p: RiverPuzzle): RiverSolution? {
        val s = solve(p) ?: return null
        if (p.timeLimit != null && s.cost > p.timeLimit) return null
        return s
    }
}

// ---------------------------------------------------------------------------
// Puzzle collection
// ---------------------------------------------------------------------------
object RiverPuzzles {
    private fun farmerChain(eats: List<Pair<String, String>>): (List<Entity>) -> String? = { g ->
        if (g.none { it.tag == "farmer" }) {
            eats.firstOrNull { (a, b) -> g.any { it.name == a } && g.any { it.name == b } }
                ?.let { (a, b) -> "농부가 없는 사이 ${a}${josa(a, "이", "가")} ${b}${josa(b, "을", "를")} 먹었어요!" }
        } else null
    }

    private fun missionaryRule(g: List<Entity>): String? {
        val m = g.count { it.tag == "M" }
        val c = g.count { it.tag == "C" }
        return if (m > 0 && c > m) "식인종(${c})이 선교사(${m})보다 많아졌어요!" else null
    }

    private fun jealousRule(g: List<Entity>): String? {
        for (w in g.filter { it.tag == "W" }) {
            val husbandHere = g.any { it.tag == "H" && it.pair == w.pair }
            val otherMan = g.firstOrNull { it.tag == "H" && it.pair != w.pair }
            if (!husbandHere && otherMan != null) return "${w.name}${josa(w.name, "이", "가")} 남편 없이 ${otherMan.name}와(과) 함께 있어요!"
        }
        return null
    }

    private fun mc(m: Int, c: Int, rowingCannibals: Int = c): List<Entity> =
        List(m) { Entity("선교사${it + 1}", "🧑‍🦳", tag = "M") } +
            List(c) { Entity("식인종${it + 1}", "👹", tag = "C", canRow = it < rowingCannibals) }

    private fun couples(n: Int): List<Entity> {
        val names = listOf("A", "B", "C", "D")
        return (0 until n).flatMap { i ->
            listOf(Entity("남편${names[i]}", "🤵", tag = "H", pair = i), Entity("아내${names[i]}", "👰", tag = "W", pair = i))
        }
    }

    private fun farmerSet(vararg items: Pair<String, String>) =
        listOf(Entity("농부", "👨‍🌾", tag = "farmer")) + items.map { (n, e) -> Entity(n, e, canRow = false) }

    private val dogCatMouse = farmerSet("개" to "🐕", "고양이" to "🐈", "쥐" to "🐁", "치즈" to "🧀")
    private val dogCatMouseRule = farmerChain(listOf("개" to "고양이", "고양이" to "쥐", "쥐" to "치즈"))

    val all: List<RiverPuzzle> = listOf(
        // ----------------------------- 쉬움 -----------------------------
        RiverPuzzle(
            id = "fwgc", title = "농부·늑대·염소·양배추", level = RiverLevel.EASY,
            story = "농부가 늑대, 염소, 양배추를 데리고 강을 건너야 해요.",
            rules = listOf("배에는 농부와 물건 하나만 탈 수 있어요.", "노는 농부만 저을 수 있어요.", "농부가 없으면 늑대는 염소를, 염소는 양배추를 먹어요."),
            entities = farmerSet("늑대" to "🐺", "염소" to "🐐", "양배추" to "🥬"),
            capacity = 2,
            groupRule = farmerChain(listOf("늑대" to "염소", "염소" to "양배추")),
            expected = 7,
        ),
        RiverPuzzle(
            id = "mc2", title = "선교사 2·식인종 2", level = RiverLevel.EASY,
            story = "원조 퍼즐의 연습판이에요. 선교사 2명과 식인종 2명이 강을 건너요.",
            rules = listOf("배에는 2명까지 타요.", "어느 강가에서든 식인종이 선교사보다 많으면 안 돼요. (선교사가 없으면 괜찮아요)"),
            entities = mc(2, 2), capacity = 2, groupRule = ::missionaryRule, expected = 5,
        ),
        RiverPuzzle(
            id = "dogcat3", title = "농부·개·고양이·쥐·치즈", level = RiverLevel.EASY,
            story = "농부가 개, 고양이, 쥐, 치즈를 건너편으로 옮겨야 해요.",
            rules = listOf("배에는 농부와 동물이나 물건 2개까지 탈 수 있어요.", "농부가 없으면 개는 고양이를, 고양이는 쥐를, 쥐는 치즈를 먹어요."),
            entities = dogCatMouse, capacity = 3, groupRule = dogCatMouseRule, expected = 3,
        ),
        RiverPuzzle(
            id = "dogcat2", title = "함정: 농부·개·고양이·쥐·치즈", level = RiverLevel.EASY,
            story = "같은 조건인데 배가 더 작아졌어요. 정말 건널 수 있을까요?",
            rules = listOf("배에는 농부와 1개만 탈 수 있어요.", "농부가 없으면 개는 고양이를, 고양이는 쥐를, 쥐는 치즈를 먹어요.", "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."),
            entities = dogCatMouse, capacity = 2, groupRule = dogCatMouseRule, expected = null,
        ),
        RiverPuzzle(
            id = "weight", title = "몸무게 제한", level = RiverLevel.EASY,
            story = "가족 넷이 작은 보트로 강을 건너요.",
            rules = listOf("아빠 80kg, 엄마 60kg, 아이 둘은 각 40kg이에요.", "배는 100kg까지만 실을 수 있어요.", "누구나 노를 저을 수 있어요."),
            entities = listOf(
                Entity("아빠", "👨", weight = 80), Entity("엄마", "👩", weight = 60),
                Entity("아이1", "👦", weight = 40), Entity("아이2", "👧", weight = 40),
            ),
            capacity = 4, maxWeight = 100, expected = 7,
        ),
        // ----------------------------- 보통 -----------------------------
        RiverPuzzle(
            id = "mc3", title = "선교사 3·식인종 3 (원조)", level = RiverLevel.NORMAL,
            story = "가장 유명한 강 건너기 퍼즐이에요.",
            rules = listOf("배에는 2명까지 타요.", "어느 강가에서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)"),
            entities = mc(3, 3), capacity = 2, groupRule = ::missionaryRule, expected = 11,
        ),
        RiverPuzzle(
            id = "mc3row", title = "노 젓는 식인종은 1명뿐", level = RiverLevel.NORMAL,
            story = "원조와 규칙이 같지만, 식인종 중 1명만 노를 저을 줄 알아요.",
            rules = listOf("배에는 2명까지 타요.", "선교사는 모두 노를 저을 수 있고, 식인종은 식인종1만 저을 수 있어요.", "어느 강가에서든 선교사보다 식인종이 많으면 안 돼요."),
            entities = mc(3, 3, rowingCannibals = 1), capacity = 2, groupRule = ::missionaryRule, expected = 13,
        ),
        RiverPuzzle(
            id = "jealous3", title = "질투하는 남편 3쌍", level = RiverLevel.NORMAL,
            story = "세 쌍의 부부가 강을 건너요.",
            rules = listOf("배에는 2명까지 타요.", "아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요.", "배 위에서도 마찬가지예요."),
            entities = couples(3), capacity = 2, rulesOnBoat = true, groupRule = ::jealousRule, expected = 11,
        ),
        RiverPuzzle(
            id = "soldiers", title = "군인 3명과 소년 2명", level = RiverLevel.NORMAL,
            story = "군인들이 소년들의 작은 배를 빌려 강을 건너요.",
            rules = listOf("배에는 소년 2명이 함께 타거나, 소년 1명 또는 어른 1명만 탈 수 있어요.", "누구나 노를 저을 수 있어요."),
            entities = List(3) { Entity("군인${it + 1}", "💂", tag = "S") } + List(2) { Entity("소년${it + 1}", "👦", tag = "B") },
            capacity = 2,
            boatRule = { g -> if (g.any { it.tag == "S" } && g.size > 1) "어른은 혼자만 탈 수 있어요" else null },
            expected = 13,
        ),
        RiverPuzzle(
            id = "torch4", title = "손전등 다리 건너기", level = RiverLevel.NORMAL,
            story = "캄캄한 밤, 네 사람이 낡은 다리를 건너야 해요.",
            rules = listOf("각자 1·2·5·10분이 걸려요.", "다리에는 2명까지 올라갈 수 있고, 손전등은 하나뿐이라 건널 때 꼭 가져가야 해요.", "함께 건널 때는 느린 사람 속도에 맞춰요.", "17분 안에 모두 건너세요."),
            entities = listOf(Entity("민수", "🧒", time = 1), Entity("지혜", "👧", time = 2), Entity("아빠", "👨", time = 5), Entity("할머니", "👵", time = 10)),
            capacity = 2, mode = CrossMode.BRIDGE, timeLimit = 17, expected = 17,
        ),
        RiverPuzzle(
            id = "torch4b", title = "손전등 다리 (15분)", level = RiverLevel.NORMAL,
            story = "이번엔 1·2·5·8분 걸리는 네 사람이에요.",
            rules = listOf("다리에는 2명까지, 손전등은 하나뿐이에요.", "함께 건널 때는 느린 사람 속도에 맞춰요.", "15분 안에 모두 건너세요."),
            entities = listOf(Entity("하나", "🧒", time = 1), Entity("두리", "👧", time = 2), Entity("오빠", "🧑", time = 5), Entity("삼촌", "👨", time = 8)),
            capacity = 2, mode = CrossMode.BRIDGE, timeLimit = 15, expected = 15,
        ),
        // ----------------------------- 어려움 -----------------------------
        RiverPuzzle(
            id = "mc4b3", title = "선교사 4·식인종 4, 배 3명", level = RiverLevel.HARD,
            story = "인원이 늘어난 대신 배도 커졌어요.",
            rules = listOf("배에는 3명까지 타요.", "강가와 배 위 어디서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)"),
            entities = mc(4, 4), capacity = 3, rulesOnBoat = true, groupRule = ::missionaryRule, expected = 9,
        ),
        RiverPuzzle(
            id = "mc4b2", title = "함정: 선교사 4·식인종 4, 배 2명", level = RiverLevel.HARD,
            story = "배가 2명짜리라면 어떨까요?",
            rules = listOf("배에는 2명까지 타요.", "어느 강가에서든 선교사보다 식인종이 많으면 안 돼요.", "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."),
            entities = mc(4, 4), capacity = 2, groupRule = ::missionaryRule, expected = null,
        ),
        RiverPuzzle(
            id = "mc5b3", title = "선교사 5·식인종 5, 배 3명", level = RiverLevel.HARD,
            story = "열 명이 3인승 배 하나로 건너요.",
            rules = listOf("배에는 3명까지 타요.", "강가와 배 위 어디서든 선교사보다 식인종이 많으면 안 돼요. (선교사가 0명이면 괜찮아요)"),
            entities = mc(5, 5), capacity = 3, rulesOnBoat = true, groupRule = ::missionaryRule, expected = 11,
        ),
        RiverPuzzle(
            id = "torch5", title = "손전등 다리 (30초 제한)", level = RiverLevel.HARD,
            story = "다섯 사람이 30초 안에 모두 다리를 건너야 해요. 손전등 배터리가 30초 남았거든요!",
            rules = listOf("각자 1·3·6·8·12초가 걸려요.", "다리에는 2명까지, 손전등은 하나뿐이에요.", "함께 건널 때는 느린 사람 속도에 맞춰요."),
            entities = listOf(
                Entity("동생", "🧒", time = 1), Entity("누나", "👧", time = 3), Entity("엄마", "👩", time = 6),
                Entity("아빠", "👨", time = 8), Entity("할아버지", "👴", time = 12),
            ),
            capacity = 2, mode = CrossMode.BRIDGE, timeLimit = 30, timeUnit = "초", expected = 29,
        ),
        RiverPuzzle(
            id = "jealous4", title = "질투하는 남편 4쌍, 배 3명", level = RiverLevel.HARD,
            story = "네 쌍의 부부가 3인승 배로 건너요.",
            rules = listOf("배에는 3명까지 타요.", "아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요.", "배 위에서도 마찬가지예요."),
            entities = couples(4), capacity = 3, rulesOnBoat = true, groupRule = ::jealousRule, expected = 9,
        ),
        RiverPuzzle(
            id = "family", title = "가족과 경찰·도둑", level = RiverLevel.HARD,
            story = "아빠, 엄마, 아들 둘, 딸 둘, 그리고 도둑을 호송하는 경찰이 강을 건너요.",
            rules = listOf(
                "배에는 2명까지 타고, 노는 아빠·엄마·경찰만 저을 수 있어요.",
                "엄마가 없으면 아빠가 딸을 혼내요.",
                "아빠가 없으면 엄마가 아들을 혼내요.",
                "경찰이 없으면 도둑이 다른 사람을 해쳐요.",
                "이 규칙들은 배 위에서도 똑같이 적용돼요.",
            ),
            entities = listOf(
                Entity("아빠", "👨", tag = "dad"), Entity("엄마", "👩", tag = "mom"),
                Entity("아들1", "👦", tag = "son", canRow = false), Entity("아들2", "👦", tag = "son", canRow = false),
                Entity("딸1", "👧", tag = "daughter", canRow = false), Entity("딸2", "👧", tag = "daughter", canRow = false),
                Entity("경찰", "👮", tag = "police"), Entity("도둑", "🦹", tag = "thief", canRow = false),
            ),
            capacity = 2, rulesOnBoat = true,
            groupRule = { g ->
                val has = { t: String -> g.any { it.tag == t } }
                when {
                    has("thief") && !has("police") && g.size > 1 -> "경찰이 없는 사이 도둑이 가족을 해쳤어요!"
                    has("dad") && !has("mom") && has("daughter") -> "엄마가 없는 사이 아빠가 딸을 혼냈어요!"
                    has("mom") && !has("dad") && has("son") -> "아빠가 없는 사이 엄마가 아들을 혼냈어요!"
                    else -> null
                }
            },
            expected = 17,
        ),
        RiverPuzzle(
            id = "jealous4b2", title = "함정: 질투하는 남편 4쌍, 배 2명", level = RiverLevel.HARD,
            story = "네 쌍의 부부인데 배는 2인승이에요.",
            rules = listOf("배에는 2명까지 타요.", "아내가 다른 남자와 함께 있으려면 자기 남편도 같이 있어야 해요. 배 위도 마찬가지예요.", "불가능하다고 생각하면 '불가능해요!' 버튼을 누르세요."),
            entities = couples(4), capacity = 2, rulesOnBoat = true, groupRule = ::jealousRule, expected = null,
        ),
    )

    fun byId(id: String) = all.first { it.id == id }
}

/** Picks the right Korean particle depending on whether the word ends with a final consonant. */
fun josa(word: String, withBatchim: String, without: String): String {
    val ch = word.lastOrNull() ?: return without
    if (ch !in '가'..'힣') return if (ch.isDigit() && ch in "013678") withBatchim else without
    return if ((ch - '가') % 28 != 0) withBatchim else without
}
