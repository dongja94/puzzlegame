package com.minipuzzle.app.ui

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.offset
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.unit.round
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.zIndex

/**
 * Small drag & drop engine shared by the card games and the river puzzle.
 *
 * Sources are marked with [dragSource], targets with [dropTarget]; the dragged copy is drawn by
 * [DragHost]. Keys are arbitrary values chosen by each screen. A drop goes to the accepted target
 * that overlaps the dragged item the most; when nothing accepts it the item slides back.
 */
class DragDropState {
    var source by mutableStateOf<Any?>(null)
        private set
    internal var visual: (@Composable () -> Unit)? by mutableStateOf(null)
    internal var origin by mutableStateOf(Offset.Zero) // root coordinates of the dragged item
    internal var offset by mutableStateOf(Offset.Zero)
    internal var itemSize by mutableStateOf(Size.Zero)
    internal var returning by mutableStateOf(false)
    internal val targets = HashMap<Any, LayoutCoordinates>()

    /** Called when a drag starts (e.g. to clear a tap selection). */
    var onStart: (src: Any) -> Unit = {}
    var accept: (src: Any, target: Any) -> Boolean = { _, _ -> false }
    /** Perform the move; return false to let the item slide back. */
    var onDrop: (src: Any, target: Any) -> Boolean = { _, _ -> false }
    /** Dropped where nothing accepts it; [target] is the most-overlapped target, if any. */
    var onReject: (src: Any, target: Any?) -> Unit = { _, _ -> }

    val isDragging get() = source != null

    /** The accepted target currently under the dragged item (for highlighting). */
    val hover: Any? by derivedStateOf {
        val src = source
        if (src == null || returning) null else best(src, offset, acceptedOnly = true)
    }

    private fun best(src: Any, off: Offset, acceptedOnly: Boolean): Any? {
        val r = Rect(origin + off, itemSize)
        var bestKey: Any? = null
        var bestArea = 0f
        for ((k, c) in targets) {
            if (!c.isAttached) continue
            val b = Rect(c.positionInRoot(), c.size.toSize())
            val i = r.intersect(b)
            if (i.width <= 0f || i.height <= 0f) continue
            val area = i.width * i.height
            if (area > bestArea && (!acceptedOnly || accept(src, k))) {
                bestKey = k
                bestArea = area
            }
        }
        return bestKey
    }

    internal fun start(key: Any, bounds: Rect, v: @Composable () -> Unit) {
        if (source != null) return
        origin = bounds.topLeft
        itemSize = bounds.size
        offset = Offset.Zero
        visual = v
        returning = false
        source = key
        onStart(key)
    }

    internal fun end(key: Any) {
        val src = source ?: return
        if (src != key || returning) return
        val t = best(src, offset, acceptedOnly = true)
        if (t != null && onDrop(src, t)) {
            clear()
        } else {
            if (t == null) onReject(src, best(src, offset, acceptedOnly = false))
            returning = true
        }
    }

    internal fun cancel(key: Any) {
        if (source == key) returning = true
    }

    internal fun clear() {
        source = null
        visual = null
        offset = Offset.Zero
        returning = false
    }
}

/** Hosts the floating copy of whatever is being dragged. Put it around the game board. */
@Composable
fun DragHost(state: DragDropState, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    var hostOrigin by remember { mutableStateOf(Offset.Zero) }
    LaunchedEffect(state.returning) {
        if (state.returning) {
            val from = state.offset
            animate(0f, 1f, animationSpec = tween(170)) { v, _ -> state.offset = from * (1f - v) }
            state.clear()
        }
    }
    Box(modifier.onGloballyPositioned { hostOrigin = it.positionInRoot() }) {
        content()
        val v = state.visual
        if (state.source != null && v != null) {
            Box(
                Modifier
                    .zIndex(100f)
                    .offset { (state.origin + state.offset - hostOrigin).round() }
                    .graphicsLayer {
                        scaleX = 1.06f
                        scaleY = 1.06f
                        shadowElevation = 12f
                    },
            ) { v() }
        }
    }
}

/** Makes this element draggable with [key]; null key = not draggable. [visual] is the floating copy. */
fun Modifier.dragSource(state: DragDropState?, key: Any?, visual: @Composable () -> Unit): Modifier =
    if (state == null || key == null) this else composed {
        val coords = remember { arrayOfNulls<LayoutCoordinates>(1) }
        val curKey by rememberUpdatedState(key)
        val curVisual by rememberUpdatedState(visual)
        Modifier
            .onGloballyPositioned { coords[0] = it }
            .pointerInput(state) {
                detectDragGestures(
                    onDragStart = {
                        val c = coords[0]
                        if (c != null && c.isAttached) state.start(curKey, Rect(c.positionInRoot(), c.size.toSize()), curVisual)
                    },
                    onDragEnd = { state.end(curKey) },
                    onDragCancel = { state.cancel(curKey) },
                ) { change, amount ->
                    if (state.source == curKey && !state.returning) {
                        change.consume()
                        state.offset += amount
                    }
                }
            }
    }

/** Registers this element as a drop target with [key]; null key = not a target. */
fun Modifier.dropTarget(state: DragDropState?, key: Any?): Modifier =
    if (state == null || key == null) this else composed {
        DisposableEffect(state, key) {
            onDispose { state.targets.remove(key) }
        }
        Modifier.onGloballyPositioned { state.targets[key] = it }
    }
