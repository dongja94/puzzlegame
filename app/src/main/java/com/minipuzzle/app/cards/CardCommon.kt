package com.minipuzzle.app.cards

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import com.minipuzzle.app.R
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.minipuzzle.app.ui.DragDropState
import com.minipuzzle.app.ui.PuzzleColors
import com.minipuzzle.app.ui.dragSource
import com.minipuzzle.app.ui.dropTarget
import org.json.JSONArray

enum class Suit(val symbol: String, val red: Boolean) {
    S("♠\uFE0E", false), H("♥\uFE0E", true), D("♦\uFE0E", true), C("♣\uFE0E", false);
}

data class Card(val suit: Suit, val rank: Int) {
    val red: Boolean get() = suit.red
    val label: String
        get() = when (rank) {
            1 -> "A"; 11 -> "J"; 12 -> "Q"; 13 -> "K"; else -> rank.toString()
        }

    companion object {
        fun parse(code: String) = Card(Suit.valueOf(code.substring(0, 1)), code.substring(1).toInt())
    }
}

/** A card in a pile that may be face down. */
data class PCard(val card: Card, val up: Boolean)

fun JSONArray.toCards(): List<Card> = (0 until length()).map { Card.parse(getString(it)) }
fun JSONArray.toCardColumns(): List<List<Card>> = (0 until length()).map { getJSONArray(it).toCards() }

/** Height / width of a card, matching the card face images. */
const val CARD_RATIO = 1.75f

/** Drop zones shared by the card games. */
sealed interface Zone {
    data class Tab(val i: Int) : Zone
    data class Found(val i: Int) : Zone
    data class Cell(val i: Int) : Zone
}

/**
 * A single card slot that can be dragged from and dropped on. [under] is shown beneath the top
 * card (visible while the top card is being dragged away).
 */
@Composable
fun CardSlot(
    top: Card?,
    under: Card?,
    width: Dp,
    drag: DragDropState,
    dragKey: Any?,
    dropKey: Any?,
    placeholder: String?,
    selected: Boolean = false,
    onClick: () -> Unit,
) {
    val hovered = dropKey != null && drag.hover == dropKey
    Box(Modifier.dropTarget(drag, dropKey)) {
        CardView(under, true, width, placeholder = placeholder, selected = hovered && top == null, onClick = onClick)
        if (top != null) {
            val hidden = dragKey != null && drag.source == dragKey
            CardView(
                card = top,
                faceUp = true,
                width = width,
                modifier = Modifier
                    .dragSource(drag, dragKey) { CardView(top, true, width) }
                    .graphicsLayer { alpha = if (hidden) 0f else 1f },
                selected = selected || hovered,
                onClick = onClick,
            )
        }
    }
}

@Composable
fun CardView(
    card: Card?,
    faceUp: Boolean,
    width: Dp,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    hint: Boolean = false,
    dimmed: Boolean = false,
    placeholder: String? = null,
    onClick: (() -> Unit)? = null,
) {
    val height = width * CARD_RATIO
    val shape = RoundedCornerShape(width * 0.06f)
    val density = LocalDensity.current
    val clickMod = if (onClick != null) {
        Modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = onClick,
        )
    } else Modifier

    val borderColor = when {
        selected -> PuzzleColors.Select
        hint -> PuzzleColors.Hint
        else -> Color(0x55000000)
    }
    val borderWidth = if (selected || hint) 3.dp else 0.7.dp

    if (card == null) {
        Box(
            modifier
                .size(width, height)
                .border(if (selected) 3.dp else 1.5.dp, if (selected) PuzzleColors.Select else Color(0x66FFFFFF), shape)
                .background(Color(0x22000000), shape)
                .then(clickMod),
            contentAlignment = Alignment.Center,
        ) {
            if (placeholder != null) {
                Text(placeholder, color = Color(0x99FFFFFF), fontSize = with(density) { (width * 0.38f).toSp() })
            }
        }
        return
    }

    if (!faceUp) {
        Box(
            modifier
                .size(width, height)
                .background(PuzzleColors.CardBack, shape)
                .border(borderWidth, if (selected || hint) borderColor else Color.White.copy(alpha = 0.8f), shape)
                .padding(width * 0.1f)
                .border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(width * 0.06f))
                .then(clickMod),
        )
        return
    }

    Box(
        modifier
            .size(width, height)
            .then(clickMod),
    ) {
        Image(
            painter = painterResource(cardImage(card)),
            contentDescription = null,
            contentScale = ContentScale.FillBounds,
            modifier = Modifier.fillMaxSize(),
        )
        // Always outline the card so overlapping white cards stay distinguishable.
        Box(
            Modifier.fillMaxSize().border(
                if (selected || hint) borderWidth else 1.2.dp,
                if (selected || hint) borderColor else Color(0xFF555555),
                shape,
            ),
        )
        if (selected) Box(Modifier.fillMaxSize().background(PuzzleColors.Select.copy(alpha = 0.18f), shape))
        if (dimmed) Box(Modifier.fillMaxSize().background(Color(0x47000000), shape))
    }
}

/** Card face images sliced from the 52-card sheet, ordered by [Suit] then rank A..K. */
private val CARD_IMAGES = intArrayOf(
        R.drawable.card_s1, R.drawable.card_s2, R.drawable.card_s3, R.drawable.card_s4, R.drawable.card_s5, R.drawable.card_s6, R.drawable.card_s7, R.drawable.card_s8, R.drawable.card_s9, R.drawable.card_s10, R.drawable.card_s11, R.drawable.card_s12, R.drawable.card_s13,
        R.drawable.card_h1, R.drawable.card_h2, R.drawable.card_h3, R.drawable.card_h4, R.drawable.card_h5, R.drawable.card_h6, R.drawable.card_h7, R.drawable.card_h8, R.drawable.card_h9, R.drawable.card_h10, R.drawable.card_h11, R.drawable.card_h12, R.drawable.card_h13,
        R.drawable.card_d1, R.drawable.card_d2, R.drawable.card_d3, R.drawable.card_d4, R.drawable.card_d5, R.drawable.card_d6, R.drawable.card_d7, R.drawable.card_d8, R.drawable.card_d9, R.drawable.card_d10, R.drawable.card_d11, R.drawable.card_d12, R.drawable.card_d13,
        R.drawable.card_c1, R.drawable.card_c2, R.drawable.card_c3, R.drawable.card_c4, R.drawable.card_c5, R.drawable.card_c6, R.drawable.card_c7, R.drawable.card_c8, R.drawable.card_c9, R.drawable.card_c10, R.drawable.card_c11, R.drawable.card_c12, R.drawable.card_c13,
)

private fun cardImage(card: Card): Int = CARD_IMAGES[card.suit.ordinal * 13 + card.rank - 1]

/**
 * A vertical fanned pile. Gaps shrink automatically so the whole pile fits into [maxHeight].
 * [onCardClick] receives the card index; [onPileClick] fires when the empty area is tapped.
 * With [drag], card i can be dragged (taking every card above it) when [dragKey] returns a key,
 * and the whole pile is a drop target under [dropKey].
 */
@Composable
fun FannedPile(
    cards: List<PCard>,
    width: Dp,
    maxHeight: Dp,
    selectedFrom: Int? = null,
    hintFrom: Int? = null,
    highlightPile: Boolean = false,
    drag: DragDropState? = null,
    dragKey: (Int) -> Any? = { null },
    dropKey: Any? = null,
    onCardClick: (Int) -> Unit,
    onPileClick: () -> Unit,
) {
    val cardH = width * CARD_RATIO
    val downGap0 = cardH * 0.13f
    val upGap0 = cardH * 0.3f
    var total = 0.dp
    for (i in 0 until cards.size - 1) total += if (cards[i].up) upGap0 else downGap0
    val available = maxHeight - cardH
    val scale = if (total > available && total > 0.dp) available / total else 1f
    val ys = ArrayList<Dp>(cards.size)
    var y = 0.dp
    for (pc in cards) {
        ys += y
        y += (if (pc.up) upGap0 else downGap0) * scale
    }
    val src = drag?.source
    val hiddenFrom = if (src == null) null else cards.indices.firstOrNull { cards[it].up && dragKey(it) == src }
    val hovered = drag != null && dropKey != null && drag.hover == dropKey

    Box(
        Modifier
            .size(width, maxHeight)
            .dropTarget(drag, dropKey)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onPileClick),
    ) {
        if (cards.isEmpty()) {
            CardView(null, false, width, selected = highlightPile || hovered, placeholder = "", onClick = onPileClick)
        }
        cards.forEachIndexed { i, pc ->
            val key = if (pc.up) dragKey(i) else null
            CardView(
                card = pc.card,
                faceUp = pc.up,
                width = width,
                modifier = Modifier
                    .offset(y = ys[i])
                    .dragSource(drag, key) {
                        Box(Modifier.size(width, cardH + (ys.last() - ys[i]))) {
                            for (j in i..cards.lastIndex) {
                                CardView(cards[j].card, cards[j].up, width, Modifier.offset(y = ys[j] - ys[i]))
                            }
                        }
                    }
                    .graphicsLayer { alpha = if (hiddenFrom != null && i >= hiddenFrom) 0f else 1f },
                selected = (selectedFrom != null && i >= selectedFrom) || (hovered && i == cards.lastIndex),
                hint = (hintFrom != null && i >= hintFrom) || (highlightPile && i == cards.lastIndex),
                onClick = { onCardClick(i) },
            )
        }
    }
}
