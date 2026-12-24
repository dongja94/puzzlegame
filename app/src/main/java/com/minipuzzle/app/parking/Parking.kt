package com.minipuzzle.app.parking

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.minipuzzle.app.GameCallbacks
import com.minipuzzle.app.core.AutoSave
import com.minipuzzle.app.core.History
import com.minipuzzle.app.core.Level
import com.minipuzzle.app.core.LocalGenerator
import com.minipuzzle.app.ui.ActionBar
import com.minipuzzle.app.ui.GameScaffold
import com.minipuzzle.app.ui.ResultDialog
import com.minipuzzle.app.ui.SmallAction
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

/** A car (len 2) or truck (len 3). (x, y) is its top-left cell; [front] is +1 (right/down) or -1 (left/up). */
data class Car(val id: Int, val x: Int, val y: Int, val len: Int, val horizontal: Boolean, val front: Int, val color: Int) {
    fun cells(): List<Pair<Int, Int>> = (0 until len).map { if (horizontal) (x + it) to y else x to (y + it) }
    fun occupies(cx: Int, cy: Int) =
        if (horizontal) cy == y && cx in x until x + len else cx == x && cy in y until y + len
}

/** [gone] remembers which way each departed car left (+1/-1 along its axis), for the exit animation. */
data class ParkState(val cars: List<Car>, val gone: Map<Int, Int> = emptyMap(), val moves: Int = 0)

object ParkingRules {
    /**
     * Drives [car] along its axis in [dir] (+1/-1) past every free cell.
     * Returns how many cells it can move and whether it reaches the lot edge (and so leaves).
     */
    fun drive(w: Int, h: Int, cars: List<Car>, car: Car, dir: Int): Pair<Int, Boolean> {
        val occ = HashSet<Int>()
        for (c in cars) if (c.id != car.id) for ((cx, cy) in c.cells()) occ += cy * w + cx
        var steps = 0
        while (true) {
            // offset (along the axis, from the car's top-left cell) of the cell just ahead of it
            val lead = if (dir > 0) car.len + steps else -steps - 1
            val cx = if (car.horizontal) car.x + lead else car.x
            val cy = if (car.horizontal) car.y else car.y + lead
            if (cx !in 0 until w || cy !in 0 until h) return steps to true
            if (cy * w + cx in occ) return steps to false
            steps++
        }
    }

    fun canExit(w: Int, h: Int, cars: List<Car>, car: Car) = drive(w, h, cars, car, 1).second || drive(w, h, cars, car, -1).second

    fun move(w: Int, h: Int, s: ParkState, id: Int, dir: Int): ParkState? {
        val car = s.cars.firstOrNull { it.id == id } ?: return null
        val (steps, exits) = drive(w, h, s.cars, car, dir)
        if (exits) return s.copy(cars = s.cars - car, gone = s.gone + (id to dir), moves = s.moves + 1)
        if (steps == 0) return null
        val d = steps * dir
        val moved = if (car.horizontal) car.copy(x = car.x + d) else car.copy(y = car.y + d)
        return s.copy(cars = s.cars.map { if (it.id == id) moved else it }, moves = s.moves + 1)
    }

    fun parseCars(data: JSONObject): List<Car> {
        val a = data.getJSONArray("cars")
        return (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            Car(i, o.getInt("x"), o.getInt("y"), o.getInt("len"), o.getBoolean("h"), o.getInt("f"), o.getInt("c"))
        }
    }
}

object ParkingGen : LocalGenerator {
    override val rules =
        "차를 앞이나 뒤로 밀면 막힐 때까지 달려요. 가는 길이 주차장 끝까지 비어 있으면 밖으로 빠져나가요. " +
            "차를 톡 누르면 앞쪽으로 출발해요. 모든 차를 빼내면 성공!"

    override fun levelInfo(level: Level) = when (level) {
        Level.EASY -> "6×6 주차장 · 차 9대 안팎"
        Level.MEDIUM -> "7×7 주차장 · 차 14대 안팎 · 트럭 등장"
        Level.HARD -> "8×8 주차장 · 차 20대 안팎 · 트럭 많음"
    }

    const val COLORS = 8

    private class Spec(val size: Int, val cars: Int, val truck: Double)

    private fun spec(level: Level) = when (level) {
        Level.EASY -> Spec(6, 9, 0.0)
        Level.MEDIUM -> Spec(7, 14, 0.15)
        Level.HARD -> Spec(8, 20, 0.25)
    }

    override fun generate(level: Level, rnd: Random): JSONObject {
        val sp = spec(level)
        var best: List<Car>? = null
        var bestFree = Int.MAX_VALUE
        // keep the fullest lot with the fewest cars that can leave right away
        repeat(40) {
            val cars = build(sp, rnd)
            if (cars.size < sp.cars - 1) return@repeat
            val free = cars.count { ParkingRules.canExit(sp.size, sp.size, cars, it) }
            if (free < bestFree) {
                best = cars
                bestFree = free
            }
        }
        val cars = best ?: build(sp, rnd)
        return JSONObject()
            .put("w", sp.size)
            .put("h", sp.size)
            .put("cars", JSONArray().also { a ->
                for (c in cars) a.put(
                    JSONObject().put("x", c.x).put("y", c.y).put("len", c.len).put("h", c.horizontal).put("f", c.front).put("c", c.color),
                )
            })
    }

    /**
     * Reverse construction: a car is parked only if, with the cars parked so far, it could drive out.
     * Removing the cars in reverse order then always works, so every lot is solvable.
     */
    private fun build(sp: Spec, rnd: Random): List<Car> {
        val w = sp.size
        val occ = BooleanArray(w * w)
        val cars = ArrayList<Car>()
        var tries = 0
        while (cars.size < sp.cars && tries < 4000) {
            tries++
            val len = if (rnd.nextDouble() < sp.truck) 3 else 2
            val hor = rnd.nextBoolean()
            val x = rnd.nextInt(if (hor) w - len + 1 else w)
            val y = rnd.nextInt(if (hor) w else w - len + 1)
            val car = Car(cars.size, x, y, len, hor, if (rnd.nextBoolean()) 1 else -1, rnd.nextInt(COLORS))
            if (car.cells().any { (cx, cy) -> occ[cy * w + cx] }) continue
            if (!ParkingRules.canExit(w, w, cars, car)) continue
            cars += car
            for ((cx, cy) in car.cells()) occ[cy * w + cx] = true
        }
        return cars
    }
}

private val CarColors = listOf(
    Color(0xFFE53935), Color(0xFF1E88E5), Color(0xFFFDD835), Color(0xFF43A047),
    Color(0xFF8E24AA), Color(0xFFFB8C00), Color(0xFF00ACC1), Color(0xFFF06292),
)

/** Progress for "이어서 하기": where each remaining car stands, which cars left (and which way), and the move count. */
internal object ParkingSave {
    fun encode(s: ParkState): JSONObject = JSONObject()
        .put("cars", JSONArray().also { a -> for (c in s.cars) a.put(JSONObject().put("id", c.id).put("x", c.x).put("y", c.y)) })
        .put("gone", JSONObject().also { g -> for ((id, d) in s.gone) g.put("$id", d) })
        .put("moves", s.moves)

    fun decode(o: JSONObject, w: Int, h: Int, allCars: List<Car>): ParkState {
        val byId = allCars.associateBy { it.id }
        val a = o.getJSONArray("cars")
        val cars = (0 until a.length()).map { i ->
            val c = a.getJSONObject(i)
            val car = byId.getValue(c.getInt("id"))
            // a car only slides along its own axis
            if (car.horizontal) car.copy(x = c.getInt("x")) else car.copy(y = c.getInt("y"))
        }
        val g = o.getJSONObject("gone")
        val gone = g.keys().asSequence().associate { it.toInt() to g.getInt(it) }
        require(cars.map { it.id }.toSet().size == cars.size && gone.keys.all { it in byId } && cars.none { it.id in gone })
        require(cars.size + gone.size == allCars.size)
        val occ = HashSet<Int>()
        for (c in cars) for ((cx, cy) in c.cells()) {
            require(cx in 0 until w && cy in 0 until h && occ.add(cy * w + cx))
        }
        return ParkState(cars, gone, o.optInt("moves"))
    }
}

@Composable
fun ParkingScreen(data: JSONObject, level: Level, cb: GameCallbacks) {
    val w = remember { data.getInt("w") }
    val h = remember { data.getInt("h") }
    val allCars = remember { ParkingRules.parseCars(data) }
    val initial = remember { ParkState(allCars) }
    val history = remember { History(cb.restore { ParkingSave.decode(it, w, h, allCars) } ?: initial) }
    val s = history.state
    AutoSave(cb.onSave, s) { ParkingSave.encode(it) }
    val solved = s.cars.isEmpty()
    var reported by remember { mutableStateOf(false) }
    if (solved && !reported) {
        reported = true
        cb.onWin()
    }

    // read the live state: pointer handlers are installed once
    fun go(id: Int, dir: Int) {
        val cur = history.state
        if (cur.cars.isEmpty()) return
        ParkingRules.move(w, h, cur, id, dir)?.let { history.push(it) }
    }

    GameScaffold(
        title = "주차장 탈출",
        subtitle = "${level.label} · 남은 차 ${s.cars.size}대 · 이동 ${s.moves}회",
        onBack = cb.onBack,
        background = Color(0xFF263238),
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "차를 앞뒤로 밀어서 빼내세요 · 누르면 앞으로 출발",
                color = Color.White.copy(alpha = 0.8f),
                fontSize = 13.sp,
                modifier = Modifier.padding(top = 8.dp),
            )
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).padding(12.dp), contentAlignment = Alignment.Center) {
                val cell = minOf(maxWidth / w, maxHeight / h)
                val cellPx = with(LocalDensity.current) { cell.toPx() }
                fun carAt(o: Offset): Car? {
                    val cx = (o.x / cellPx).toInt()
                    val cy = (o.y / cellPx).toInt()
                    return history.state.cars.firstOrNull { it.occupies(cx, cy) }
                }
                Box(
                    Modifier
                        .size(cell * w, cell * h)
                        .clipToBounds()
                        .pointerInput(cellPx) {
                            detectTapGestures { o -> carAt(o)?.let { go(it.id, it.front) } }
                        }
                        .pointerInput(cellPx) {
                            var start = Offset.Zero
                            var total = Offset.Zero
                            detectDragGestures(
                                onDragStart = {
                                    start = it
                                    total = Offset.Zero
                                },
                                onDragEnd = {
                                    carAt(start)?.let { car ->
                                        val along = if (car.horizontal) total.x else total.y
                                        if (abs(along) > cellPx * 0.3f) go(car.id, if (along > 0) 1 else -1)
                                    }
                                },
                            ) { change, amount ->
                                change.consume()
                                total += amount
                            }
                        },
                ) {
                    Canvas(Modifier.fillMaxSize()) { drawLot(w, h) }
                    for (car in allCars) key(car.id) { CarView(car, history.state, w, h, cell, cellPx) }
                }
            }
            ActionBar(Modifier.background(Color(0xFF1C262B))) {
                SmallAction("되돌리기", enabled = history.canUndo) { history.undo() }
                SmallAction("처음부터", enabled = history.canUndo || s != initial) { history.reset(initial) }
                SmallAction("새 문제") { cb.onNewGame() }
            }
        }
    }

    if (solved) {
        ResultDialog(
            title = "🎉 주차장이 비었어요!",
            message = "차 ${allCars.size}대를 ${s.moves}번 만에 모두 빼냈어요.",
            confirmText = "새 문제",
            onConfirm = cb.onNewGame,
            dismissText = "나가기",
            onDismiss = cb.onBack,
        )
    }
}

@Composable
private fun CarView(car: Car, s: ParkState, w: Int, h: Int, cell: Dp, cellPx: Float) {
    val cur = s.cars.firstOrNull { it.id == car.id }
    // a departed car sits just outside the lot on the side it drove out of
    val (tx, ty) = when {
        cur != null -> cur.x.toFloat() to cur.y.toFloat()
        car.horizontal -> (if ((s.gone[car.id] ?: 1) > 0) w + 0.5f else -car.len - 0.5f) to car.y.toFloat()
        else -> car.x.toFloat() to (if ((s.gone[car.id] ?: 1) > 0) h + 0.5f else -car.len - 0.5f)
    }
    val ax by animateFloatAsState(tx, tween(320, easing = FastOutSlowInEasing), label = "carX")
    val ay by animateFloatAsState(ty, tween(320, easing = FastOutSlowInEasing), label = "carY")
    Box(
        Modifier
            .offset { IntOffset((ax * cellPx).roundToInt(), (ay * cellPx).roundToInt()) }
            .size(if (car.horizontal) cell * car.len else cell, if (car.horizontal) cell else cell * car.len),
    ) {
        Canvas(Modifier.fillMaxSize()) { drawCar(car) }
    }
}

private fun DrawScope.drawLot(w: Int, h: Int) {
    val c = size.width / w
    drawRect(Color(0xFF37474F))
    // painted bay lines
    for (k in 1 until w) drawLine(Color.White.copy(alpha = 0.10f), Offset(k * c, 0f), Offset(k * c, size.height), 1.5f)
    for (k in 1 until h) drawLine(Color.White.copy(alpha = 0.10f), Offset(0f, k * c), Offset(size.width, k * c), 1.5f)
    for (y in 0 until h) for (x in 0 until w) {
        drawCircle(Color.White.copy(alpha = 0.06f), c * 0.08f, Offset((x + 0.5f) * c, (y + 0.5f) * c))
    }
    // yellow kerb stripe: every edge is an exit
    drawRect(Color(0xFFFFCA28).copy(alpha = 0.55f), style = Stroke(c * 0.06f))
}

private fun DrawScope.drawCar(car: Car) {
    val hor = car.horizontal
    val len = if (hor) size.width else size.height
    val across = if (hor) size.height else size.width
    // a = distance from the back bumper, b = distance across the car
    fun pt(a: Float, b: Float): Offset {
        val along = if (car.front > 0) a else len - a
        return if (hor) Offset(along, b) else Offset(b, along)
    }
    fun box(a0: Float, a1: Float, b0: Float, b1: Float, color: Color, r: Float) {
        val p0 = pt(a0, b0)
        val p1 = pt(a1, b1)
        drawRoundRect(
            color,
            Offset(min(p0.x, p1.x), min(p0.y, p1.y)),
            Size(abs(p1.x - p0.x), abs(p1.y - p0.y)),
            CornerRadius(r),
        )
    }
    val pad = across * 0.1f
    val body = CarColors[car.color % CarColors.size]
    val glass = Color(0xFF263238).copy(alpha = 0.75f)
    box(pad * 0.5f, len - pad * 0.2f, pad * 1.2f, across - pad * 0.4f, Color.Black.copy(alpha = 0.3f), across * 0.22f) // shadow
    box(pad, len - pad, pad, across - pad, body, across * 0.22f)
    if (car.len >= 3) {
        // truck: cargo box behind, cab in front
        box(pad * 1.6f, len * 0.66f, pad * 1.6f, across - pad * 1.6f, Color.White.copy(alpha = 0.28f), across * 0.06f)
        box(len * 0.74f, len * 0.82f, across * 0.2f, across * 0.8f, glass, across * 0.06f)
    } else {
        box(len * 0.30f, len * 0.56f, across * 0.22f, across * 0.78f, Color.White.copy(alpha = 0.18f), across * 0.1f) // roof
        box(len * 0.58f, len * 0.72f, across * 0.2f, across * 0.8f, glass, across * 0.08f) // windscreen
        box(len * 0.16f, len * 0.27f, across * 0.24f, across * 0.76f, glass, across * 0.08f) // rear window
    }
    val bulb = across * 0.08f
    drawCircle(Color(0xFFFFF59D), bulb, pt(len - pad * 1.6f, across * 0.27f))
    drawCircle(Color(0xFFFFF59D), bulb, pt(len - pad * 1.6f, across * 0.73f))
    box(pad * 1.1f, pad * 1.9f, across * 0.18f, across * 0.34f, Color(0xFFB71C1C), 2f)
    box(pad * 1.1f, pad * 1.9f, across * 0.66f, across * 0.82f, Color(0xFFB71C1C), 2f)
    val outline = max(1f, across * 0.025f)
    val p0 = pt(pad, pad)
    val p1 = pt(len - pad, across - pad)
    drawRoundRect(
        Color.Black.copy(alpha = 0.35f),
        Offset(min(p0.x, p1.x), min(p0.y, p1.y)),
        Size(abs(p1.x - p0.x), abs(p1.y - p0.y)),
        CornerRadius(across * 0.22f),
        style = Stroke(outline),
    )
}
