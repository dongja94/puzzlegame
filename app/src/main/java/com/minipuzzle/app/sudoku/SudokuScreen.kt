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
import androidx.compose.ui.text.font.FontWeight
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

    fun input(n: Int) {
        val i = selected
        if (i < 0 || givens[i] != 0 || solved) return
        if (noteMode) {
            if (s.values[i] != 0) return
            val cur = s.notes[i]
            val next = if (n in cur) cur - n else cur + n
            history.push(s.copy(notes = s.notes.toMutableList().also { it[i] = next }))
            return
        }
        if (s.values[i] == n) return
        val wrong = solution[i] != n
        val values = s.values.toMutableList().also { it[i] = n }
        // placing a number clears it from the notes of its peers
        val notes = s.notes.toMutableList()
        notes[i] = emptySet()
        if (!wrong) for (p in peers(i)) if (n in notes[p]) notes[p] = notes[p] - n
        history.push(s.copy(values = values, notes = notes, mistakes = s.mistakes + if (wrong) 1 else 0))
    }

    fun erase() {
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
    val selValue = if (selected >= 0) s.values[selected] else 0

    GameScaffold(
        title = "스도쿠",
        subtitle = "${level.label} · %02d:%02d · 실수 ${s.mistakes} · 힌트 ${s.hintsUsed}".format(seconds / 60, seconds % 60),
        onBack = cb.onBack,
        // "새 문제" lives in the top bar so the controls under the board need only one row
        actions = { TextButton(onClick = cb.onNewGame) { Text("새 문제", color = Color.White, fontSize = 14.sp) } },
    ) { pad ->
        val board: @Composable (Modifier) -> Unit = { m ->
            SudokuBoard(m, s, givens, solution, selected, selValue) { selected = it }
        }
        val actions: @Composable () -> Unit = {
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo() }
                SmallAction("지우기") { erase() }
                SmallAction(if (noteMode) "메모 ON" else "메모 OFF", primary = noteMode) { noteMode = !noteMode }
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
                            NumberPadRow((r * 3 + 1)..(r * 3 + 3), keyH, counts, noteMode, ::input)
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
                    NumberPadRow(1..9, (keyW / 0.8f).coerceIn(40.dp, 60.dp), counts, noteMode, ::input)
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
    onSelect: (Int) -> Unit,
) {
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
                            sameNumber = selValue != 0 && s.values[i] == selValue,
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
private fun NumberPadRow(numbers: IntRange, keyHeight: Dp, counts: IntArray, noteMode: Boolean, onInput: (Int) -> Unit) {
    val density = LocalDensity.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (n in numbers) {
            val done = counts[n] >= 9
            Column(
                Modifier
                    .weight(1f)
                    .height(keyHeight)
                    .background(if (done) Color(0xFFE0E0E0) else Color.White, RoundedCornerShape(10.dp))
                    .border(1.dp, if (noteMode) PuzzleColors.Gold else Color(0xFFCCCCCC), RoundedCornerShape(10.dp))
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
    size: Dp,
    onClick: () -> Unit,
) {
    val bg = when {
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
        if (value != 0) {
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
                        Box(Modifier.weight(1f).fillMaxSize(), contentAlignment = Alignment.Center) {
                            if (n in notes) Text("$n", fontSize = with(density) { (size * 0.24f).toSp() }, color = Color.Gray, lineHeight = with(density) { (size * 0.26f).toSp() })
                        }
                    }
                }
            }
        }
    }
}
