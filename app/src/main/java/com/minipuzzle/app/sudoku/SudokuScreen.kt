package com.minipuzzle.app.sudoku

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import kotlinx.coroutines.delay
import org.json.JSONObject

private val SimColor = Color(0xFF7B1FA2)

data class SudokuState(
    val values: List<Int>, // 0 = empty
    val notes: List<Set<Int>>,
    val mistakes: Int = 0,
    val hintsUsed: Int = 0,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SudokuScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val givens = remember { data.getString("puzzle").map { it - '0' } }
    val solution = remember { data.getString("solution").map { it - '0' } }
    val history = remember { History(SudokuState(givens, List(81) { emptySet() })) }
    val s = history.state
    var selected by remember { mutableIntStateOf(-1) }
    var noteMode by remember { mutableStateOf(false) }
    var simMode by remember { mutableStateOf(false) }
    // the one candidate being tried out: (cell index, digit) — only one at a time on the whole board
    var simTarget by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    var seconds by remember { mutableIntStateOf(0) }
    var reported by remember { mutableStateOf(false) }
    val solved = s.values == solution

    LaunchedEffect(solved) {
        while (!solved) {
            delay(1000)
            seconds++
        }
    }
    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    fun peers(i: Int): List<Int> = (0 until 81).filter { j ->
        j != i && (j / 9 == i / 9 || j % 9 == i % 9 || (j / 27 == i / 27 && (j % 9) / 3 == (i % 9) / 3))
    }

    /** Fills cell [i] with [n] for real, exactly as a normal number-pad entry. */
    fun place(i: Int, n: Int) {
        if (s.values[i] == n) return
        val wrong = solution[i] != n
        val values = s.values.toMutableList().also { it[i] = n }
        // placing a number clears it from the notes of its peers
        val notes = s.notes.toMutableList()
        notes[i] = emptySet()
        if (!wrong) for (p in peers(i)) if (n in notes[p]) notes[p] = notes[p] - n
        history.push(s.copy(values = values, notes = notes, mistakes = s.mistakes + if (wrong) 1 else 0))
    }

    fun input(n: Int) {
        val i = selected
        if (i < 0 || givens[i] != 0 || solved) return
        if (simMode) {
            // only a digit already in this cell's notes can be simulated; pressing it again cancels
            if (s.values[i] != 0 || n !in s.notes[i]) return
            simTarget = if (simTarget == (i to n)) null else i to n
            return
        }
        if (noteMode) {
            if (s.values[i] != 0) return
            val cur = s.notes[i]
            val next = if (n in cur) cur - n else cur + n
            history.push(s.copy(notes = s.notes.toMutableList().also { it[i] = next }))
            return
        }
        place(i, n)
    }

    fun erase() {
        if (simMode) {
            simTarget = null
            return
        }
        val i = selected
        if (i < 0 || givens[i] != 0) return
        if (s.values[i] == 0 && s.notes[i].isEmpty()) return
        history.push(
            s.copy(
                values = s.values.toMutableList().also { it[i] = 0 },
                notes = s.notes.toMutableList().also { it[i] = emptySet() },
            ),
        )
    }

    fun hint() {
        var i = selected
        if (i < 0 || givens[i] != 0 || s.values[i] == solution[i]) {
            i = (0 until 81).firstOrNull { s.values[it] != solution[it] } ?: return
            selected = i
        }
        val values = s.values.toMutableList().also { it[i] = solution[i] }
        val notes = s.notes.toMutableList()
        notes[i] = emptySet()
        for (p in peers(i)) notes[p] = notes[p] - solution[i]
        history.push(s.copy(values = values, notes = notes, hintsUsed = s.hintsUsed + 1))
    }

    val counts = IntArray(10).also { arr -> s.values.forEachIndexed { i, v -> if (v != 0 && v == solution[i]) arr[v]++ } }
    // The simulation stays valid only while its cell is still empty and still holds that note (undo etc. may change it).
    val sim = simTarget?.takeIf { (c, n) -> simMode && s.values[c] == 0 && n in s.notes[c] }
    // Treat the simulated digit as if it were filled in and check it against the sudoku rules:
    // a peer already holding the digit is a direct clash, and a peer whose only note is that digit would be left with none.
    val simConflicts: Set<Int> = sim?.let { (c, n) ->
        peers(c).filter { p -> s.values[p] == n || (s.values[p] == 0 && s.notes[p] == setOf(n)) }.toSet()
    } ?: emptySet()
    val selValue = when {
        selected < 0 -> 0
        sim != null && sim.first == selected -> sim.second
        else -> s.values[selected]
    }

    val padBorder = when {
        simMode -> SimColor
        noteMode -> PuzzleColors.Gold
        else -> Color(0xFFCCCCCC)
    }

    GameScaffold(
        title = "스도쿠",
        subtitle = "${level.label} · %02d:%02d · 실수 ${s.mistakes} · 힌트 ${s.hintsUsed}".format(seconds / 60, seconds % 60),
        onBack = cb.onBack,
        // "새 문제" lives in the top bar so the controls under the board need only one row
        actions = { TextButton(onClick = cb.onNewGame) { Text("새 문제", color = Color.White, fontSize = 14.sp) } },
    ) { pad ->
        val board: @Composable (Modifier) -> Unit = { m ->
            SudokuBoard(m, s, givens, solution, selected, selValue, sim, simConflicts) { selected = it }
        }
        val actions: @Composable () -> Unit = {
            if (simMode) {
                val msg = when {
                    sim == null -> "메모가 있는 칸을 고르고 메모 숫자를 눌러 시험해 보세요"
                    simConflicts.isEmpty() -> "${sim.first / 9 + 1}행 ${sim.first % 9 + 1}열 = ${sim.second} · 규칙상 문제 없음"
                    else -> "${sim.first / 9 + 1}행 ${sim.first % 9 + 1}열 = ${sim.second} · 충돌 ${simConflicts.size}곳"
                }
                Text(
                    msg,
                    Modifier.fillMaxWidth().padding(bottom = 4.dp),
                    fontSize = 13.sp,
                    color = if (simConflicts.isNotEmpty()) PuzzleColors.CardRed else SimColor,
                    textAlign = TextAlign.Center,
                )
            }
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo() }
                SmallAction("지우기") { erase() }
                SmallAction(if (noteMode) "메모 ON" else "메모 OFF", primary = noteMode) {
                    noteMode = !noteMode
                    if (noteMode) simMode = false
                }
                SmallAction(if (simMode) "시뮬 ON" else "시뮬 OFF", primary = simMode) {
                    simMode = !simMode
                    if (simMode) noteMode = false else simTarget = null
                }
                if (simMode) {
                    // turn the simulated digit into a real entry (counted as a mistake if it is wrong, like any entry)
                    SmallAction("적용", enabled = sim != null && !solved, primary = true) {
                        sim?.let { (c, n) -> place(c, n) }
                        simTarget = null
                    }
                }
                SmallAction("힌트") { hint() }
            }
        }
        BoxWithConstraints(Modifier.fillMaxSize().padding(pad).padding(10.dp)) {
            val areaW = maxWidth
            val areaH = maxHeight
            if (areaW > areaH * 1.1f) {
                // landscape / wide window: board on the left, a 3x3 number pad and the buttons on the right
                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    board(Modifier.fillMaxHeight().weight(1.1f))
                    Column(
                        Modifier.fillMaxHeight().weight(1f).verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
                    ) {
                        val keyH = minOf(56.dp, (areaH - 120.dp) / 3).coerceAtLeast(36.dp)
                        for (r in 0 until 3) {
                            NumberPadRow((r * 3 + 1)..(r * 3 + 3), keyH, counts, padBorder, ::input)
                        }
                        actions()
                    }
                }
            } else {
                Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                    board(Modifier.fillMaxWidth().weight(1f))
                    Spacer(Modifier.height(8.dp))
                    // key height follows the key width, but never grows past 60dp or shrinks below 40dp
                    val keyW = (areaW - 4.dp * 8) / 9
                    NumberPadRow(1..9, (keyW / 0.8f).coerceIn(40.dp, 60.dp), counts, padBorder, ::input)
                    Spacer(Modifier.height(4.dp))
                    actions()
                }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = "🎉 완성!",
            message = "%02d:%02d 만에 풀었어요.\n실수 %d회 · 힌트 %d회".format(seconds / 60, seconds % 60, s.mistakes, s.hintsUsed),
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}

@Composable
private fun SudokuBoard(
    modifier: Modifier,
    s: SudokuState,
    givens: List<Int>,
    solution: List<Int>,
    selected: Int,
    selValue: Int,
    sim: Pair<Int, Int>?,
    simConflicts: Set<Int>,
    onSelect: (Int) -> Unit,
) {
    val simCell = sim?.first ?: -1
    val simDigit = sim?.second ?: 0
    fun isPeer(a: Int, b: Int) = a != b && (a / 9 == b / 9 || a % 9 == b % 9 || (a / 27 == b / 27 && (a % 9) / 3 == (b % 9) / 3))
    BoxWithConstraints(modifier, contentAlignment = Alignment.Center) {
        // Whole pixels per cell, so the nine cells line up exactly with the grid lines drawn on top.
        val density = LocalDensity.current
        val cellPx = with(density) { (minOf(maxWidth, maxHeight).toPx() / 9).toInt().coerceAtLeast(1) }
        val cell = with(density) { cellPx.toDp() }
        Box(
            Modifier
                .size(cell * 9)
                .background(Color.White)
                .drawWithContent {
                    drawContent()
                    val c = cellPx.toFloat()
                    for (k in 0..9) {
                        val w = if (k % 3 == 0) 2.5.dp.toPx() else 0.6.dp.toPx()
                        val col = if (k % 3 == 0) Color(0xFF333333) else Color(0xFFBBBBBB)
                        drawLine(col, Offset(k * c, 0f), Offset(k * c, c * 9), w)
                        drawLine(col, Offset(0f, k * c), Offset(c * 9, k * c), w)
                    }
                },
        ) {
            Column {
                for (r in 0 until 9) Row {
                    for (c in 0 until 9) {
                        val i = r * 9 + c
                        SudokuCell(
                            value = s.values[i],
                            notes = s.notes[i],
                            given = givens[i] != 0,
                            wrong = s.values[i] != 0 && s.values[i] != solution[i],
                            selected = i == selected,
                            related = selected >= 0 && (i / 9 == selected / 9 || i % 9 == selected % 9 ||
                                (i / 27 == selected / 27 && c / 3 == (selected % 9) / 3)),
                            sameNumber = selValue != 0 && (s.values[i] == selValue || (i == simCell && simDigit == selValue)),
                            highlightNote = selValue,
                            simValue = if (i == simCell) simDigit else 0,
                            simBad = i == simCell && simConflicts.isNotEmpty(),
                            conflict = i in simConflicts,
                            // notes of the simulated digit that the simulated placement would rule out
                            struckNote = if (simCell >= 0 && isPeer(i, simCell)) simDigit else 0,
                            size = cell,
                            onClick = { onSelect(i) },
                        )
                    }
                }
            }
        }
    }
}

/** One row of number keys; the digits scale with the key so they never spill out on small screens. */
@Composable
private fun NumberPadRow(numbers: IntRange, keyHeight: Dp, counts: IntArray, borderColor: Color, onInput: (Int) -> Unit) {
    val density = LocalDensity.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (n in numbers) {
            val done = counts[n] >= 9
            Column(
                Modifier
                    .weight(1f)
                    .height(keyHeight)
                    .background(if (done) Color(0xFFE0E0E0) else Color.White, RoundedCornerShape(10.dp))
                    .border(1.dp, borderColor, RoundedCornerShape(10.dp))
                    .clickable(enabled = !done) { onInput(n) },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                val big = with(density) { (keyHeight * 0.45f).toSp() }
                val small = with(density) { (keyHeight * 0.18f).toSp() }
                Text("$n", fontSize = big, lineHeight = big, fontWeight = FontWeight.Bold, color = if (done) Color.LightGray else PuzzleColors.Navy)
                Text("${9 - counts[n]}", fontSize = small, lineHeight = small, color = Color.Gray)
            }
        }
    }
}

@Composable
private fun SudokuCell(
    value: Int,
    notes: Set<Int>,
    given: Boolean,
    wrong: Boolean,
    selected: Boolean,
    related: Boolean,
    sameNumber: Boolean,
    highlightNote: Int,
    simValue: Int,
    simBad: Boolean,
    conflict: Boolean,
    struckNote: Int,
    size: Dp,
    onClick: () -> Unit,
) {
    val bg = when {
        conflict -> Color(0xFFFFCDD2)
        selected -> Color(0xFFBBDEFB)
        sameNumber -> Color(0xFFC5E1A5)
        related -> Color(0xFFEEF3F8)
        else -> Color.Transparent
    }
    val density = LocalDensity.current
    Box(
        Modifier.size(size).background(bg).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (simValue != 0) {
            // simulated digit: drawn like a filled-in number, in its own colour, with a ring around the cell
            val ring = if (simBad) PuzzleColors.CardRed else SimColor
            Box(Modifier.fillMaxSize().padding(2.dp).border(1.5.dp, ring, RoundedCornerShape(4.dp)))
            Text(
                "$simValue",
                fontSize = with(density) { (size * 0.58f).toSp() },
                fontWeight = FontWeight.Medium,
                fontStyle = FontStyle.Italic,
                color = ring,
            )
        } else if (value != 0) {
            Text(
                "$value",
                fontSize = with(density) { (size * 0.58f).toSp() },
                fontWeight = if (given) FontWeight.Bold else FontWeight.Medium,
                color = when {
                    given -> Color(0xFF222222)
                    wrong -> PuzzleColors.CardRed
                    else -> Color(0xFF1565C0)
                },
            )
        } else if (notes.isNotEmpty()) {
            Column(Modifier.fillMaxSize().padding(1.dp)) {
                for (r in 0 until 3) Row(Modifier.weight(1f)) {
                    for (c in 0 until 3) {
                        val n = r * 3 + c + 1
                        val struck = n == struckNote
                        val hl = !struck && n == highlightNote
                        Box(
                            Modifier
                                .weight(1f)
                                .fillMaxSize()
                                .then(if (hl && n in notes) Modifier.background(Color(0xFF9CCC65), CircleShape) else Modifier),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (n in notes) Text(
                                "$n",
                                fontSize = with(density) { (size * 0.24f).toSp() },
                                lineHeight = with(density) { (size * 0.26f).toSp() },
                                fontWeight = if (hl) FontWeight.Bold else FontWeight.Normal,
                                color = when {
                                    struck -> PuzzleColors.CardRed.copy(alpha = 0.6f)
                                    hl -> Color(0xFF1B3A0A)
                                    else -> Color.Gray
                                },
                                textDecoration = if (struck) TextDecoration.LineThrough else null,
                            )
                        }
                    }
                }
            }
        }
    }
}
