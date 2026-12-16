package com.minipuzzle.app.river

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import kotlin.math.abs
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import com.minipuzzle.app.ui.DragDropState
import com.minipuzzle.app.ui.DragHost
import com.minipuzzle.app.ui.dragSource
import com.minipuzzle.app.ui.dropTarget
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Prefs
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import kotlinx.coroutines.delay

// ---------------------------------------------------------------------------
// Puzzle list
// ---------------------------------------------------------------------------
@Composable
fun RiverListScreen(prefs: Prefs, onBack: () -> Unit, onOpen: (String) -> Unit) {
    GameScaffold(title = "강 건너기", subtitle = "${RiverPuzzles.all.size}개의 논리 퍼즐 · 서버 없이 플레이", onBack = onBack) { pad ->
        LazyColumn(
            Modifier.fillMaxSize().padding(pad),
            contentPadding = PaddingValues(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            for (level in RiverLevel.entries) {
                item {
                    val color = when (level) {
                        RiverLevel.EASY -> PuzzleColors.Mint
                        RiverLevel.NORMAL -> PuzzleColors.Gold
                        RiverLevel.HARD -> PuzzleColors.Coral
                    }
                    Text(level.label, fontWeight = FontWeight.Bold, color = color, fontSize = 16.sp, modifier = Modifier.padding(top = 6.dp))
                }
                items(RiverPuzzles.all.filter { it.level == level }) { p ->
                    val cleared = prefs.wins("river_${p.id}") > 0
                    val best = prefs.wins("river_${p.id}_best") > 0
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { onOpen(p.id) },
                        shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        elevation = CardDefaults.cardElevation(2.dp),
                    ) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                p.entities.map { it.emoji }.distinct().take(3).joinToString(""),
                                fontSize = 20.sp,
                                modifier = Modifier.width(84.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.title, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                Text(p.story, fontSize = 12.sp, color = Color.Gray, maxLines = 2)
                            }
                            Text(if (best) "⭐" else if (cleared) "✅" else "", fontSize = 20.sp)
                        }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------------
data class RiverState(
    val mask: Int = 0, // bit set = on the far side
    val boatRight: Boolean = false,
    val moves: Int = 0,
    val time: Int = 0,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RiverPlayScreen(puzzleId: String, onBack: () -> Unit, onSolved: (optimal: Boolean) -> Unit, onOpenOther: (String) -> Unit) {
    val p = remember(puzzleId) { RiverPuzzles.byId(puzzleId) }
    val optimum = remember(puzzleId) { RiverSolver.optimum(p) }
    val history = remember(puzzleId) { History(RiverState()) }
    val s = history.state
    var boat by remember(puzzleId) { mutableStateOf(0) } // entities currently in the boat
    var hint by remember(puzzleId) { mutableStateOf(0) }
    var toast by remember { mutableStateOf<String?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }
    // Short screens need every pixel for the board, so the rules start folded there ("규칙" opens them).
    val compact = LocalConfiguration.current.screenHeightDp < 720
    var showRules by remember { mutableStateOf(!compact) }
    var impossibleResult by remember { mutableStateOf<Boolean?>(null) }
    var reported by remember(puzzleId) { mutableStateOf(false) }

    val solved = s.mask == p.full
    val isBridge = p.mode == CrossMode.BRIDGE
    val score = if (isBridge) s.time else s.moves
    val best = optimum?.let { if (isBridge) it.cost else it.moves }

    LaunchedEffect(toast) {
        if (toast != null) {
            delay(2200)
            toast = null
        }
    }
    if (solved && !reported) {
        reported = true
        onSolved(best != null && score <= best)
    }

    fun onBoatSide(i: Int) = ((s.mask shr i) and 1 == 1) == s.boatRight

    fun toggle(i: Int) {
        if (solved || failure != null) return
        val bit = 1 shl i
        if (boat and bit != 0) {
            boat = boat and bit.inv()
            return
        }
        if (!onBoatSide(i)) {
            toast = if (isBridge) "🔦 손전등이 반대편에 있어요" else "⛵ 배가 반대편에 있어요"
            return
        }
        if (Integer.bitCount(boat) >= p.capacity) {
            toast = if (isBridge) "다리에는 ${p.capacity}명까지만 올라가요" else "배에는 ${p.capacity}명(개)까지만 타요"
            return
        }
        boat = boat or bit
    }

    /** Sends the boat across; returns false when the current load is not allowed to go. */
    fun cross(): Boolean {
        p.boatProblem(boat)?.let {
            toast = it
            return false
        }
        val v = p.violation(s.mask, boat)
        val next = RiverState(s.mask xor boat, !s.boatRight, s.moves + 1, s.time + p.cost(boat))
        history.push(next)
        boat = 0
        hint = 0
        when {
            v != null -> failure = v
            p.timeLimit != null && next.time > p.timeLimit -> failure = "시간 초과! ${next.time}${p.timeUnit}가 걸렸어요. (제한 ${p.timeLimit}${p.timeUnit})"
        }
        return true
    }

    fun showHint() {
        if (optimum == null) {
            toast = "음… 정말 풀 수 있는 퍼즐일까요? 🤔"
            return
        }
        val sol = RiverSolver.solve(p, s.mask, s.boatRight)
        if (sol == null || (p.timeLimit != null && s.time + sol.cost > p.timeLimit)) {
            toast = "지금 상태로는 성공할 수 없어요. 되돌리기를 해 보세요."
            return
        }
        hint = sol.steps.first()
        boat = 0
        toast = "다음: " + p.members(hint).joinToString(", ") { it.name } + " 건너기"
    }

    fun restart() {
        history.reset(RiverState())
        boat = 0
        hint = 0
        failure = null
    }

    val drag = remember(puzzleId) { DragDropState() }
    drag.onStart = { hint = 0 }
    drag.accept = { src, t ->
        val inBoat = boat and (1 shl (src as Int)) != 0
        if (t == BOAT_ZONE) !inBoat else inBoat
    }
    drag.onDrop = { src, _ ->
        val before = boat
        toggle(src as Int)
        boat != before
    }

    val subtitle = if (isBridge) "경과 ${s.time}${p.timeUnit} / 제한 ${p.timeLimit}${p.timeUnit}" else "건넌 횟수 ${s.moves}"
    GameScaffold(
        title = p.title,
        subtitle = "${p.level.label} · $subtitle",
        onBack = onBack,
        bottomBarColor = Color(0xFFE9E4D8),
        bottomBar = {
            Column {
                ActionBar {
                    SmallAction(if (isBridge) "🔦 건너기" else "⛵ 출발", primary = true, enabled = boat != 0 && !solved) { cross() }
                    SmallAction("되돌리기", enabled = history.canUndo) {
                        history.undo()
                        boat = 0
                        failure = null
                    }
                    SmallAction("처음부터", enabled = history.canUndo) { restart() }
                }
                ActionBar {
                    SmallAction("힌트") { showHint() }
                    SmallAction("규칙") { showRules = !showRules }
                    SmallAction("불가능해요!") { impossibleResult = optimum == null }
                }
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            if (showRules) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = if (compact) 96.dp else 170.dp)
                        .background(Color.White)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) {
                    Text(p.story, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    for (r in p.rules) Text("• $r", fontSize = 12.sp, color = Color.DarkGray, lineHeight = 16.sp)
                }
            }
            DragHost(drag, Modifier.fillMaxWidth().weight(1f)) {
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val boatHeight = 64.dp
                // A bank must fit its title and one row of chips, and the river must stay taller than the
                // boat (otherwise the travel distance turns negative: the boat is drawn over the far bank and
                // swipes go backwards). When the screen is too short for that, the board scrolls instead.
                // title row (16sp) + one chip row (~60sp) scale with the font size, padding does not
                val bankMin = 12.dp + 76.dp * LocalDensity.current.fontScale
                val riverMin = boatHeight + 16.dp
                val fits = maxHeight >= bankMin * 2 + riverMin
                val riverH: Dp
                val bankH: Dp
                if (fits) {
                    val r = (maxHeight * 0.4f).coerceAtLeast(riverMin)
                    if ((maxHeight - r) / 2 >= bankMin) {
                        riverH = r
                        bankH = (maxHeight - r) / 2
                    } else {
                        bankH = bankMin
                        riverH = maxHeight - bankMin * 2
                    }
                } else {
                    bankH = bankMin
                    riverH = riverMin
                }
                Column(if (fits) Modifier.fillMaxSize() else Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                    // far bank
                    Bank(
                        title = "🏁 ${p.endBank}",
                        entities = p.entities.indices.filter { (s.mask shr it) and 1 == 1 && boat and (1 shl it) == 0 },
                        p = p,
                        hint = hint,
                        color = Color(0xFF8BC34A),
                        modifier = if (fits) Modifier.height(bankH) else Modifier.heightIn(min = 28.dp),
                        scrollChips = fits,
                        drag = drag,
                        zone = FAR_ZONE,
                        onTap = ::toggle,
                    )
                    // river
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(riverH)
                            .clipToBounds()
                            .background(
                                if (isBridge) Brush.verticalGradient(listOf(Color(0xFF263238), Color(0xFF37474F), Color(0xFF263238)))
                                else Brush.verticalGradient(listOf(Color(0xFF4FC3F7), Color(0xFF0288D1), Color(0xFF4FC3F7))),
                            ),
                    ) {
                        if (isBridge) {
                            // planks
                            Box(Modifier.align(Alignment.Center).fillMaxWidth(0.5f).fillMaxHeight().background(Color(0x668D6E63)))
                        }
                        val travel = riverH - boatHeight
                        // Boat position as a fraction of the river (0 = far bank at the top, 1 = start bank).
                        // A swipe moves this value directly, so a crossing continues from where the finger let go
                        // instead of jumping back and replaying the whole trip.
                        val target = if (s.boatRight) 0f else 1f
                        val pos = remember(puzzleId) { Animatable(target) }
                        val scope = rememberCoroutineScope()
                        LaunchedEffect(target) { pos.animateTo(target, tween(450)) }
                        val boatHovered = drag.hover == BOAT_ZONE
                        Box(
                            Modifier
                                .align(Alignment.TopCenter)
                                .offset(y = travel * pos.value)
                                .height(boatHeight)
                                .fillMaxWidth(0.82f)
                                .dropTarget(drag, BOAT_ZONE)
                                .pointerInput(s, boat, solved, travel) {
                                    val max = travel.toPx().coerceAtLeast(1f)
                                    detectVerticalDragGestures(
                                        onDragEnd = {
                                            val toward = abs(pos.value - target)
                                            // cross() empties the boat, so remember the load before calling it
                                            val loaded = boat
                                            val crossed = toward > 0.35f && loaded != 0 && !solved && cross()
                                            if (toward > 0.35f && loaded == 0) toast = if (isBridge) "먼저 건널 사람을 끌어다 놓으세요" else "먼저 배에 태울 사람을 끌어다 놓으세요"
                                            // Not crossed: slide back to the bank. Crossed: LaunchedEffect(target) finishes the trip.
                                            if (!crossed) scope.launch { pos.animateTo(target, tween(250)) }
                                        },
                                        onDragCancel = { scope.launch { pos.animateTo(target, tween(250)) } },
                                    ) { change, dy ->
                                        change.consume()
                                        val next = (pos.value + dy / max).coerceIn(0f, 1f)
                                        scope.launch { pos.snapTo(next) }
                                    }
                                }
                                .background(if (isBridge) Color(0xFF6D4C41) else Color(0xFF8D5524), RoundedCornerShape(bottomStart = 28.dp, bottomEnd = 28.dp, topStart = 6.dp, topEnd = 6.dp))
                                .border(if (boatHovered) 3.dp else 2.dp, if (boatHovered) PuzzleColors.Hint else Color(0xFF5D3A1A), RoundedCornerShape(bottomStart = 28.dp, bottomEnd = 28.dp, topStart = 6.dp, topEnd = 6.dp))
                                .padding(horizontal = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            val inBoat = p.entities.indices.filter { boat and (1 shl it) != 0 }
                            if (inBoat.isEmpty()) {
                                Text(
                                    "${p.vehicle} " + if (isBridge) "건널 사람을 여기로 끌어다 놓으세요 (최대 ${p.capacity})" else "탈 사람을 여기로 끌어다 놓으세요 (최대 ${p.capacity})",
                                    color = Color.White.copy(alpha = 0.85f),
                                    fontSize = 12.sp,
                                )
                            } else {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(p.vehicle, fontSize = 18.sp)
                                    for (i in inBoat) DraggableChip(p, i, drag, hinted = false, onClick = { toggle(i) })
                                    if (p.maxWeight != null) {
                                        Text("${p.members(boat).sumOf { it.weight }}/${p.maxWeight}kg", color = Color.White, fontSize = 11.sp)
                                    }
                                }
                            }
                        }
                        toast?.let {
                            Text(
                                it,
                                color = Color.White,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .align(Alignment.Center)
                                    .background(Color(0xCC000000), RoundedCornerShape(10.dp))
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
                    }
                    // near bank
                    Bank(
                        title = "🚩 ${p.startBank}",
                        entities = p.entities.indices.filter { (s.mask shr it) and 1 == 0 && boat and (1 shl it) == 0 },
                        p = p,
                        hint = hint,
                        color = Color(0xFFC5A572),
                        modifier = if (fits) Modifier.height(bankH) else Modifier.heightIn(min = 28.dp),
                        scrollChips = fits,
                        drag = drag,
                        zone = NEAR_ZONE,
                        onTap = ::toggle,
                    )
                }
            }
            }
        }
    }

    failure?.let { msg ->
        ResultDialog(
            title = "😱 실패!",
            message = msg,
            confirmText = "되돌리기",
            onConfirm = {
                history.undo()
                failure = null
            },
            dismissText = "처음부터",
            onDismiss = { restart() },
        )
    }

    if (solved && failure == null) {
        val perfect = best != null && score <= best
        val unit = if (isBridge) p.timeUnit else "회"
        val others = RiverPuzzles.all
        val next = others.getOrNull(others.indexOf(p) + 1)
        ResultDialog(
            title = if (perfect) "🏆 완벽해요!" else "🎉 성공!",
            message = if (perfect) "최소 기록 $score$unit 만에 모두 건넜어요!" else "$score$unit 만에 건넜어요.\n최소 기록은 $best$unit 이에요. 다시 도전해 볼까요?",
            confirmText = if (next != null) "다음 퍼즐" else "목록으로",
            onConfirm = { if (next != null) onOpenOther(next.id) else onBack() },
            dismissText = "다시 하기",
            onDismiss = { restart() },
        )
    }

    impossibleResult?.let { correct ->
        val solvedText = best?.let { if (isBridge) "최소 ${it}${p.timeUnit}" else "최소 ${it}회" } ?: ""
        ResultDialog(
            title = if (correct) "🎯 정답!" else "🙅 아니에요",
            message = if (correct) "맞아요, 이 퍼즐은 어떤 방법으로도 풀 수 없어요. 함정을 간파했네요!"
            else "이 퍼즐은 풀 수 있어요! ($solvedText) 조금 더 생각해 보세요.",
            confirmText = "확인",
            onConfirm = {
                impossibleResult = null
                if (correct && !reported) {
                    reported = true
                    onSolved(true)
                }
            },
            onDismiss = { impossibleResult = null },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Bank(
    title: String,
    entities: List<Int>,
    p: RiverPuzzle,
    hint: Int,
    color: Color,
    modifier: Modifier,
    drag: DragDropState,
    zone: String,
    onTap: (Int) -> Unit,
    scrollChips: Boolean = true,
) {
    val hovered = drag.hover == zone
    Column(
        modifier
            .fillMaxWidth()
            .dropTarget(drag, zone)
            .background(if (hovered) color.copy(alpha = 0.75f) else color)
            .border(if (hovered) 3.dp else 0.dp, if (hovered) PuzzleColors.Hint else Color.Transparent)
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        Text(title, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = Color(0xFF33421F))
        Spacer(Modifier.height(2.dp))
        FlowRow(
            // inside the scrolling board a nested vertical scroll would get an infinite height, so only scroll when fixed
            if (scrollChips) Modifier.fillMaxWidth().verticalScroll(rememberScrollState()) else Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            // every entity keeps its own slot so nothing jumps around when someone boards;
            // on a short (scrolling) board an empty bank folds down to its title to leave room for the rest
            if (scrollChips || entities.isNotEmpty()) for (i in p.entities.indices) {
                if (i in entities) {
                    DraggableChip(p, i, drag, hinted = hint and (1 shl i) != 0, onClick = { onTap(i) })
                } else {
                    Box(Modifier.alpha(0f)) { EntityChip(p.entities[i], showRower(p), hinted = false, onClick = {}) }
                }
            }
        }
    }
}

private const val BOAT_ZONE = "boat"
private const val NEAR_ZONE = "near"
private const val FAR_ZONE = "far"

@Composable
private fun DraggableChip(p: RiverPuzzle, i: Int, drag: DragDropState, hinted: Boolean, onClick: () -> Unit) {
    val e = p.entities[i]
    val rower = showRower(p)
    EntityChip(
        e, rower, hinted, onClick,
        modifier = Modifier
            .dragSource(drag, i) { EntityChip(e, rower, hinted = false, onClick = {}) }
            .graphicsLayer { alpha = if (drag.source == i) 0f else 1f },
    )
}

private fun showRower(p: RiverPuzzle) = p.mode == CrossMode.BOAT && p.entities.any { !it.canRow }

@Composable
private fun EntityChip(e: Entity, showRower: Boolean, hinted: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier
            .background(Color.White, RoundedCornerShape(12.dp))
            .border(if (hinted) 3.dp else 1.dp, if (hinted) PuzzleColors.Hint else Color(0x33000000), RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(e.emoji, fontSize = 26.sp)
        Text(
            e.label + if (showRower && e.canRow) " 🚣" else "",
            fontSize = 11.sp,
            color = if (e.canRow) Color(0xFF222222) else Color(0xFF777777),
        )
    }
}
