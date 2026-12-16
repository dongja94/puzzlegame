package com.minipuzzle.app.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color

enum class Level(val key: String, val label: String) {
    EASY("easy", "초급"),
    MEDIUM("medium", "중급"),
    HARD("hard", "고급"),
}

enum class GameType(
    val key: String,
    val title: String,
    val icon: String,
    val summary: String,
    val color: Color,
    val fromServer: Boolean = true,
) {
    KLONDIKE("klondike", "클론다이크", "🃏", "7줄 솔리테어의 기본", Color(0xFF2E7D32)),
    SPIDER("spider", "스파이더", "🕷", "같은 무늬로 K→A 완성", Color(0xFF37474F)),
    FREECELL("freecell", "프리셀", "🗃", "빈 칸을 활용하는 전략 카드", Color(0xFF1565C0)),
    PYRAMID("pyramid", "피라미드", "🔺", "두 장의 합을 13으로", Color(0xFFAD6800)),
    TRIPEAKS("tripeaks", "트라이픽스", "🏔️", "±1 카드로 세 봉우리 정복", Color(0xFF6A1B9A)),
    SUDOKU("sudoku", "스도쿠", "🔢", "9×9 숫자 퍼즐", Color(0xFFC62828)),
    SOKOBAN("sokoban", "창고 정리", "📦", "상자를 밀어 목표 지점으로", Color(0xFF8D6E63)),
    RIVER("river", "강 건너기", "⛵", "선교사·식인종 등 논리 퍼즐", Color(0xFF00838F), fromServer = false),
    BALANCE("balance", "천칭 저울", "⚖️", "저울로 가짜 금화를 찾아라", Color(0xFF5E35B1), fromServer = false),
    ;

    /** Explains what each difficulty level means for this game. */
    fun levelInfo(level: Level): String = when (this) {
        KLONDIKE -> when (level) {
            Level.EASY -> "한 장씩 넘기기 · 자동 풀이로 검증된 쉬운 배치"
            Level.MEDIUM -> "한 장씩 넘기기 · 무작위 배치"
            Level.HARD -> "세 장씩 넘기기 · 무작위 배치"
        }
        SPIDER -> when (level) {
            Level.EASY -> "1가지 무늬 (♠)"
            Level.MEDIUM -> "2가지 무늬 (♠♥)"
            Level.HARD -> "4가지 무늬 (♠♥♦♣)"
        }
        FREECELL -> when (level) {
            Level.EASY -> "프리셀 4칸 · 풀이 가능 검증"
            Level.MEDIUM -> "프리셀 3칸 · 풀이 가능 검증"
            Level.HARD -> "프리셀 2칸 · 풀이 가능 검증"
        }
        PYRAMID -> when (level) {
            Level.EASY -> "덱 무제한 재사용 · 풀이 가능 검증"
            Level.MEDIUM -> "덱 3회까지 · 풀이 가능 검증"
            Level.HARD -> "덱 2회까지 · 풀이 가능 검증"
        }
        TRIPEAKS -> when (level) {
            Level.EASY -> "K↔A 연결 허용 · 풀이 가능 검증"
            Level.MEDIUM -> "K↔A 연결 없음 · 풀이 가능 검증"
            Level.HARD -> "K↔A 연결 없음 · 수읽기가 필요한 배치"
        }
        SUDOKU -> when (level) {
            Level.EASY -> "힌트 36개 이상 · 기본 기법만으로 풀림"
            Level.MEDIUM -> "힌트 30개 안팎 · 기본 기법만으로 풀림"
            Level.HARD -> "힌트 27개 이하 · 고급 기법 필요"
        }
        SOKOBAN -> when (level) {
            Level.EASY -> "상자 2개 · 작은 방"
            Level.MEDIUM -> "상자 3개 · 중간 방"
            Level.HARD -> "상자 4개 · 넓은 방"
        }
        RIVER, BALANCE -> ""
    }
}

/** Immutable-state history with undo, observable by Compose. */
class History<T>(initial: T) {
    var state by mutableStateOf(initial)
        private set
    private val stack = mutableStateListOf<T>()

    val canUndo: Boolean get() = stack.isNotEmpty()

    fun push(next: T) {
        stack.add(state)
        state = next
    }

    /** Replace current state without creating an undo point (e.g. animation steps). */
    fun replace(next: T) {
        state = next
    }

    fun undo() {
        if (stack.isNotEmpty()) state = stack.removeAt(stack.lastIndex)
    }

    fun reset(next: T) {
        stack.clear()
        state = next
    }
}
