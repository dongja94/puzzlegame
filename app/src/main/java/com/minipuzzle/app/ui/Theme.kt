package com.minipuzzle.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object PuzzleColors {
    val Navy = Color(0xFF1E3A5F)
    val Paper = Color(0xFFF4F1EA)
    val Felt = Color(0xFF1F6B45)
    val FeltDark = Color(0xFF17573A)
    val Gold = Color(0xFFF2B33D)
    val Coral = Color(0xFFE85D4A)
    val Mint = Color(0xFF4FB286)
    val CardRed = Color(0xFFC62828)
    val CardBlack = Color(0xFF212121)
    val CardBack = Color(0xFF2B5797)
    val Select = Color(0xFFFFC107)
    val Hint = Color(0xFF00BCD4)
}

private val scheme = lightColorScheme(
    primary = PuzzleColors.Navy,
    onPrimary = Color.White,
    secondary = PuzzleColors.Coral,
    tertiary = PuzzleColors.Mint,
    background = PuzzleColors.Paper,
    surface = Color.White,
)

@Composable
fun MiniPuzzleTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, content = content)
}
