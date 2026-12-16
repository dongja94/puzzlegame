package com.minipuzzle.app.balance

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.core.Prefs
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.DragDropState
import com.minipuzzle.app.ui.DragHost
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import com.minipuzzle.app.ui.dragSource
import com.minipuzzle.app.ui.dropTarget
import kotlinx.coroutines.delay
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin

private const val POOL = 0
private const val LEFT = 1
private const val RIGHT = 2
private val ZONE_KEYS = listOf("pool", "left", "right")

private val Brass = Color(0xFFB8862B)
private val BrassDark = Color(0xFF7A5512)

// ---------------------------------------------------------------------------
// Stage list
// ---------------------------------------------------------------------------
@Composable
fun BalanceListScreen(prefs: Prefs, onBack: () -> Unit, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val stages = remember { BalanceStages.all(context) }
    val title = remember { BalanceStages.title(context) }
    GameScaffold(title = title, subtitle = "${stages.size}개의 스테이지 · 서버 없이 플레이", onBack = onBack) { pad ->
        LazyColumn(
            Modifier.fillMaxSize().padding(pad),
            contentPadding = PaddingValues(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(stages) { s ->
                val cleared = prefs.wins("balance_${s.id}") > 0
                Card(
                    modifier = Modifier.fillMaxWidth().clickable { onOpen(s.id) },
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    elevation = CardDefaults.cardElevation(2.dp),
                ) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.size(48.dp).background(difficultyColor(s.difficulty), RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) { Text("${s.stage}", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                "${s.difficulty} · 금화 ${s.coins}개" + (if (s.referenceCoins > 0) " + 기준 ${s.referenceCoins}개" else "") +
                                    " · 저울 ${s.maxWeighings}번",
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.sp,
                            )
                            Text(s.prompt, fontSize = 12.sp, color = Color.Gray, maxLines = 2)
                        }
                        Text(if (cleared) "✅" else "", fontSize = 20.sp)
                    }
                }
            }
        }
    }
}

private fun difficultyColor(d: String): Color = when (d) {
    "입문" -> Color(0xFF66BB6A)
    "쉬움" -> PuzzleColors.Mint
    "보통" -> PuzzleColors.Gold
    "어려움" -> PuzzleColors.Coral
    "최고난도" -> Color(0xFFC62828)
    else -> Color(0xFF6A1B9A) // bosses
}

// ---------------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------------
private data class Verdict(val success: Boolean, val title: String, val message: String)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BalancePlayScreen(stageId: String, onBack: () -> Unit, onSolved: () -> Unit, onOpenOther: (String) -> Unit) {
    val context = LocalContext.current
    val stages = remember { BalanceStages.all(context) }
    val s = remember(stageId) { stages.first { it.id == stageId } }
    var cands by remember(stageId) { mutableStateOf(s.initialCandidates()) }
    val place = remember(stageId) { mutableStateListOf<Int>().apply { repeat(s.total) { add(POOL) } } }
    val log = remember(stageId) { mutableStateListOf<Weighing>() }
    var tilt by remember(stageId) { mutableStateOf<Int?>(null) } // result shown while the pans are untouched
    var toast by remember { mutableStateOf<String?>(null) }
    // Short screens need the room for the scale and the coins, so the rules start folded there ("규칙" opens them).
    val tallScreen = LocalConfiguration.current.screenHeightDp >= 720
    var showRules by remember { mutableStateOf(tallScreen) }
    var answering by remember { mutableStateOf(false) }
    var verdict by remember { mutableStateOf<Verdict?>(null) }
    var info by remember { mutableStateOf<Pair<String, String>?>(null) }
    var reported by remember(stageId) { mutableStateOf(false) }

    LaunchedEffect(toast) {
        if (toast != null) {
            delay(2200)
            toast = null
        }
    }

    val left = (0 until s.total).filter { place[it] == LEFT }
    val right = (0 until s.total).filter { place[it] == RIGHT }
    val remaining = s.maxWeighings - log.size

    fun move(i: Int, zone: Int) {
        if (place[i] != zone) {
            place[i] = zone
            tilt = null
        }
    }

    /** Table coin → the pan with fewer coins (left on a tie); coin on a pan → back to the table. */
    fun tap(i: Int) = move(i, if (place[i] != POOL) POOL else if (right.size < left.size) RIGHT else LEFT)

    fun clearPans() {
        for (i in 0 until s.total) place[i] = POOL
        tilt = null
    }

    fun restart() {
        cands = s.initialCandidates()
        log.clear()
        clearPans()
        verdict = null
    }

    fun weigh() {
        when {
            remaining <= 0 -> toast = "저울은 ${s.maxWeighings}번까지만 쓸 수 있어요. 이제 정답을 맞혀 보세요!"
            left.isEmpty() || right.isEmpty() -> toast = "양쪽 접시에 금화를 올려 주세요"
            left.size != right.size -> toast = "양쪽에 같은 개수를 올려야 비교할 수 있어요 (${left.size} 대 ${right.size})"
            else -> {
                val (r, next) = BalanceLogic.weigh(cands, left, right, s, remaining - 1)
                cands = next
                log.add(Weighing(left, right, r))
                tilt = r
            }
        }
    }

    fun submit(pick: Int, sign: Int) {
        answering = false
        val coins = cands.map { it.coin }.toSet()
        val certain = if (s.needsType) cands == setOf(Fake(pick, sign)) else coins == setOf(pick)
        if (certain) {
            if (!reported) {
                reported = true
                onSolved()
            }
            val types = cands.map { it.sign }.toSet()
            val typeText = if (types.size == 1) " (${signText(types.first())})" else ""
            verdict = Verdict(true, "🎉 정답!", "${pick + 1}번 금화가 가짜였어요$typeText.\n저울을 ${log.size}번 써서 찾아냈어요.")
        } else {
            val possible = if (s.needsType) Fake(pick, sign) in cands else pick in coins
            val actual = cands.firstOrNull { if (s.needsType) it != Fake(pick, sign) else it.coin != pick } ?: cands.first()
            val options = if (s.needsType) cands.size else coins.size
            val why = if (possible) "아직 확실하지 않았어요. 저울 결과로는 가능한 답이 ${options}가지나 남아 있었어요."
            else "저울 결과와 맞지 않는 답이에요."
            verdict = Verdict(false, "🙅 아쉬워요!", "$why\n실제 가짜는 ${actual.coin + 1}번 금화 (${signText(actual.sign)})였어요.")
        }
    }

    val drag = remember(stageId) { DragDropState() }
    drag.accept = { src, t -> ZONE_KEYS[place[src as Int]] != t }
    drag.onDrop = { src, t ->
        move(src as Int, ZONE_KEYS.indexOf(t))
        true
    }

    GameScaffold(
        title = "스테이지 ${s.stage} · ${s.difficulty}",
        subtitle = "저울 ${log.size}/${s.maxWeighings}번 사용",
        onBack = onBack,
        bottomBarColor = Color(0xFFE9E4D8),
        bottomBar = {
            Column {
                ActionBar {
                    SmallAction("⚖️ 달기", primary = true, enabled = remaining > 0 && left.isNotEmpty() && right.isNotEmpty()) { weigh() }
                    SmallAction("모두 내리기", enabled = left.isNotEmpty() || right.isNotEmpty()) { clearPans() }
                    SmallAction("처음부터", enabled = log.isNotEmpty()) { restart() }
                }
                ActionBar {
                    SmallAction("🔍 정답 맞히기", primary = true) { answering = true }
                    SmallAction("힌트") { info = "💡 힌트" to s.hint }
                    SmallAction("풀이") { info = "📖 풀이" to s.solution }
                    SmallAction("규칙") { showRules = !showRules }
                }
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            if (showRules) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = 170.dp)
                        .background(Color.White)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) {
                    Text(s.prompt, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    for (r in s.rules) Text("• $r", fontSize = 12.sp, color = Color.DarkGray, lineHeight = 16.sp)
                }
            }
            DragHost(drag, Modifier.fillMaxWidth().weight(1f)) {
              BoxWithConstraints(Modifier.fillMaxSize()) {
                // The scale shrinks (310dp → 200dp) to leave the coin table at least 150dp; below that the
                // whole board scrolls instead of squeezing the table (and its coins) to nothing.
                val poolMin = 150.dp
                val scaleH = (maxHeight - poolMin).coerceIn(200.dp, 310.dp)
                val fits = maxHeight >= scaleH + poolMin
                // A short but wide board (split screen) puts the table beside the scale instead of below it.
                val boardH = maxHeight
                val sideBySide = !fits && maxWidth > boardH * 1.3f && boardH >= 160.dp
                val scale: @Composable (Modifier, Dp) -> Unit = { m, h ->
                    Box(m) {
                        ScaleArea(s, place, tilt, drag, ::tap, h)
                        toast?.let {
                            Text(
                                it,
                                color = Color.White,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .padding(top = 6.dp, start = 16.dp, end = 16.dp)
                                    .background(Color(0xCC000000), RoundedCornerShape(10.dp))
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
                    }
                }
                val table: @Composable (Modifier) -> Unit = { m ->
                    Column(m) {
                        Pool(s, place, drag, ::tap)
                        WeighLog(s, log)
                    }
                }
                if (sideBySide) {
                    Row(Modifier.fillMaxSize().background(Color(0xFFF7F0E1)), verticalAlignment = Alignment.CenterVertically) {
                        scale(Modifier.weight(1f), boardH.coerceAtMost(310.dp))
                        table(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()))
                    }
                } else {
                    Column(
                        Modifier.fillMaxSize().background(Color(0xFFF7F0E1))
                            .then(if (fits) Modifier else Modifier.verticalScroll(rememberScrollState())),
                    ) {
                        scale(Modifier, scaleH)
                        table(if (fits) Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()) else Modifier.fillMaxWidth())
                    }
                }
              }
            }
        }
    }

    if (answering) AnswerDialog(s, onDismiss = { answering = false }, onSubmit = ::submit)

    info?.let { (title, text) ->
        ResultDialog(title = title, message = text, confirmText = "확인", onConfirm = { info = null }, onDismiss = { info = null })
    }

    verdict?.let { v ->
        val next = stages.getOrNull(stages.indexOf(s) + 1)
        if (v.success) {
            ResultDialog(
                title = v.title,
                message = v.message,
                confirmText = if (next != null) "다음 스테이지" else "목록으로",
                onConfirm = { if (next != null) onOpenOther(next.id) else onBack() },
                dismissText = "다시 하기",
                onDismiss = { restart() },
            )
        } else {
            ResultDialog(
                title = v.title,
                message = v.message + "\n\n📖 " + s.solution,
                confirmText = "다시 하기",
                onConfirm = { restart() },
                dismissText = "목록으로",
                onDismiss = onBack,
            )
        }
    }
}

private fun signText(sign: Int) = if (sign > 0) "무거움" else "가벼움"

private fun coinLabel(s: BalanceStage, i: Int) = if (s.isReference(i)) "기준" else "${i + 1}"

// ---------------------------------------------------------------------------
// Scale
// ---------------------------------------------------------------------------
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ScaleArea(s: BalanceStage, place: List<Int>, tilt: Int?, drag: DragDropState, onTap: (Int) -> Unit, height: Dp = 310.dp) {
    val angle by animateFloatAsState(
        targetValue = when (tilt) {
            1 -> 10f // left pan heavier → goes down
            -1 -> -10f
            else -> 0f
        },
        animationSpec = spring(dampingRatio = 0.35f, stiffness = 60f),
        label = "beam",
    )
    BoxWithConstraints(Modifier.fillMaxWidth().height(height)) {
        val w = maxWidth
        val cx = w / 2
        val pivotY = 52.dp
        val arm = w * 0.32f
        val rad = Math.toRadians(angle.toDouble())
        val dx = arm * cos(rad).toFloat()
        val dy = arm * sin(rad).toFloat()
        val panW = minOf(w * 0.32f, 300.dp)
        val hang = 14.dp
        // 112dp at the full 310dp height; the pans move up with the stand when the scale is shorter
        val coinArea = minOf(112.dp, height - 130.dp)
        val ends = listOf(cx - dx to pivotY + dy, cx + dx to pivotY - dy)

        Canvas(Modifier.matchParentSize()) {
            val px = cx.toPx()
            val py = pivotY.toPx()
            // stand
            drawRect(BrassDark, Offset(px - 6.dp.toPx(), py), Size(12.dp.toPx(), size.height - py - 22.dp.toPx()))
            drawRoundRect(
                BrassDark,
                Offset(px - w.toPx() * 0.14f, size.height - 26.dp.toPx()),
                Size(w.toPx() * 0.28f, 18.dp.toPx()),
                androidx.compose.ui.geometry.CornerRadius(8.dp.toPx()),
            )
            // strings and dishes
            for ((ex, ey) in ends) {
                val dishY = (ey + hang + coinArea).toPx()
                val left = (ex - panW / 2).toPx()
                val right = (ex + panW / 2).toPx()
                val top = Offset(ex.toPx(), ey.toPx())
                drawLine(Color(0xFF6D5A3A), top, Offset(left + 6.dp.toPx(), dishY), 2.dp.toPx())
                drawLine(Color(0xFF6D5A3A), top, Offset(right - 6.dp.toPx(), dishY), 2.dp.toPx())
                drawArc(Brass, 0f, 180f, true, Offset(left, dishY - 12.dp.toPx()), Size(right - left, 30.dp.toPx()))
                drawLine(BrassDark, Offset(left, dishY + 3.dp.toPx()), Offset(right, dishY + 3.dp.toPx()), 3.dp.toPx(), StrokeCap.Round)
            }
            // beam, needle and pivot
            val (lx, ly) = ends[0]
            val (rx, ry) = ends[1]
            drawLine(Brass, Offset(lx.toPx(), ly.toPx()), Offset(rx.toPx(), ry.toPx()), 9.dp.toPx(), StrokeCap.Round)
            val needle = 32.dp.toPx()
            drawLine(
                Color(0xFF5D4037),
                Offset(px, py),
                Offset(px - needle * sin(rad).toFloat(), py - needle * cos(rad).toFloat()),
                4.dp.toPx(),
                StrokeCap.Round,
            )
            drawCircle(BrassDark, 9.dp.toPx(), Offset(px, py))
            for ((ex, ey) in ends) drawCircle(BrassDark, 5.dp.toPx(), Offset(ex.toPx(), ey.toPx()))
        }

        for ((side, end) in listOf(LEFT to ends[0], RIGHT to ends[1])) {
            val (ex, ey) = end
            val onPan = place.indices.filter { place[it] == side }
            val rows = if (onPan.size > 8) 3 else 2
            val cols = maxOf(1, ceil(onPan.size / rows.toFloat()).toInt())
            val coin = minOf(42.dp, (panW - 12.dp) / cols - 3.dp, coinArea / rows - 4.dp)
            val hovered = drag.hover == ZONE_KEYS[side]
            Box(
                Modifier
                    .offset(x = ex - panW / 2, y = ey + hang)
                    .size(panW, coinArea)
                    .dropTarget(drag, ZONE_KEYS[side])
                    .background(if (hovered) PuzzleColors.Hint.copy(alpha = 0.18f) else Color.Transparent, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.BottomCenter,
            ) {
                FlowRow(
                    Modifier.fillMaxWidth().padding(horizontal = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterHorizontally),
                    verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.Bottom),
                ) {
                    for (i in onPan) DraggableCoin(s, i, coin, drag, onTap)
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Coins, pool and log
// ---------------------------------------------------------------------------
@Composable
private fun Coin(s: BalanceStage, i: Int, size: Dp, modifier: Modifier = Modifier) {
    val ref = s.isReference(i)
    val density = LocalDensity.current
    Box(
        modifier
            .size(size)
            .background(
                Brush.radialGradient(
                    if (ref) listOf(Color(0xFFF5F7F8), Color(0xFFB0BEC5)) else listOf(Color(0xFFFFE9A6), Color(0xFFE0A526)),
                ),
                CircleShape,
            )
            .border(1.5.dp, if (ref) Color(0xFF607D8B) else Color(0xFF9C6B00), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        val fs = with(density) { (size * if (ref) 0.3f else 0.42f).toSp() }
        Text(coinLabel(s, i), fontSize = fs, lineHeight = fs, fontWeight = FontWeight.Bold, color = Color(0xFF4E3500), softWrap = false)
    }
}

@Composable
private fun DraggableCoin(s: BalanceStage, i: Int, size: Dp, drag: DragDropState, onTap: (Int) -> Unit) {
    Coin(
        s, i, size,
        Modifier
            .dragSource(drag, i) { Coin(s, i, size) }
            .graphicsLayer { alpha = if (drag.source == i) 0f else 1f }
            .clickable { onTap(i) },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Pool(s: BalanceStage, place: List<Int>, drag: DragDropState, onTap: (Int) -> Unit) {
    val hovered = drag.hover == ZONE_KEYS[POOL]
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .dropTarget(drag, ZONE_KEYS[POOL])
            .background(Color.White.copy(alpha = if (hovered) 0.95f else 0.7f), RoundedCornerShape(14.dp))
            .border(if (hovered) 3.dp else 1.dp, if (hovered) PuzzleColors.Hint else Color(0x22000000), RoundedCornerShape(14.dp))
            .padding(10.dp),
    ) {
        Text("탁자 · 금화를 누르면 양쪽 접시에 번갈아 올라가요. 접시 위 금화를 누르면 내려와요. 끌어다 놓아도 돼요.", fontSize = 12.sp, color = Color.Gray)
        Spacer(Modifier.height(6.dp))
        val coin = if (s.total > 40) 38.dp else 46.dp
        FlowRow(
            Modifier.fillMaxWidth().heightIn(min = coin),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            for (i in 0 until s.total) {
                if (place[i] == POOL) DraggableCoin(s, i, coin, drag, onTap)
                else Spacer(Modifier.size(coin)) // keep every coin in its own slot
            }
        }
    }
}

@Composable
private fun WeighLog(s: BalanceStage, log: List<Weighing>) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp)) {
        Text("저울 기록", fontWeight = FontWeight.Bold, fontSize = 14.sp, color = PuzzleColors.Navy)
        if (log.isEmpty()) {
            Text("아직 저울을 쓰지 않았어요.", fontSize = 12.sp, color = Color.Gray)
        }
        log.forEachIndexed { n, w ->
            val names = { l: List<Int> -> l.joinToString(", ") { coinLabel(s, it) } }
            val result = when (w.result) {
                1 -> "왼쪽이 무거워요 ↙"
                -1 -> "오른쪽이 무거워요 ↘"
                else -> "수평이에요 ⚖️"
            }
            Text(
                "${n + 1}번째: [${names(w.left)}] 대 [${names(w.right)}] → $result",
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AnswerDialog(s: BalanceStage, onDismiss: () -> Unit, onSubmit: (pick: Int, sign: Int) -> Unit) {
    var pick by remember { mutableStateOf<Int?>(null) }
    var sign by remember { mutableStateOf(if (s.oddType == OddType.LIGHT) -1 else 1) }
    var signChosen by remember { mutableStateOf(!s.needsType) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("가짜 금화는?", fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("저울 결과로 확실히 알 수 있는 금화를 고르세요.", fontSize = 13.sp)
                Spacer(Modifier.height(10.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (i in 0 until s.coins) {
                        val selected = pick == i
                        Coin(
                            s, i, 40.dp,
                            Modifier
                                .border(if (selected) 3.dp else 0.dp, if (selected) PuzzleColors.Select else Color.Transparent, CircleShape)
                                .padding(if (selected) 3.dp else 0.dp)
                                .clickable { pick = i },
                        )
                    }
                }
                if (s.needsType) {
                    Spacer(Modifier.height(12.dp))
                    Text("가짜는 진짜보다…", fontSize = 13.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SmallAction("더 가벼워요", primary = signChosen && sign < 0) {
                            sign = -1
                            signChosen = true
                        }
                        SmallAction("더 무거워요", primary = signChosen && sign > 0) {
                            sign = 1
                            signChosen = true
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = pick != null && signChosen, onClick = { onSubmit(pick!!, sign) }) { Text("제출") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("취소") } },
    )
}
