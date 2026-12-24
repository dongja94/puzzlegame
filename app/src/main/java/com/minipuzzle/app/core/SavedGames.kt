package com.minipuzzle.app.core

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import org.json.JSONObject

/** One unfinished game per game type: the puzzle as it was loaded plus the player's progress. */
class SavedGame(
    val game: GameType,
    val level: Level,
    val puzzle: JSONObject,
    /** Progress written by the game screen; null when nothing has been played yet. */
    val state: JSONObject?,
    val savedAt: Long,
)

class SavedGames(context: Context) {
    private val sp = context.getSharedPreferences("mini_puzzle_saves", Context.MODE_PRIVATE)

    private fun key(game: GameType) = "save_${game.key}"

    fun load(game: GameType): SavedGame? = runCatching {
        val raw = sp.getString(key(game), null) ?: return null
        val o = JSONObject(raw)
        SavedGame(
            game = game,
            level = Level.entries.first { it.key == o.getString("level") },
            puzzle = o.getJSONObject("puzzle"),
            state = o.optJSONObject("state"),
            savedAt = o.optLong("savedAt", 0L),
        )
    }.getOrNull()

    fun save(game: GameType, level: Level, puzzle: JSONObject, state: JSONObject?) {
        val o = JSONObject()
            .put("level", level.key)
            .put("puzzle", puzzle)
            .put("savedAt", System.currentTimeMillis())
        if (state != null) o.put("state", state)
        sp.edit().putString(key(game), o.toString()).apply()
    }

    fun clear(game: GameType) {
        sp.edit().remove(key(game)).apply()
    }
}

/**
 * Writes the game's progress whenever [state] changes, so the game can be continued later.
 * [encode] turns the screen's state into JSON that the screen can read back through [com.minipuzzle.app.GameCallbacks.restore].
 */
@Composable
fun <T> AutoSave(onSave: (JSONObject) -> Unit, state: T, encode: (T) -> JSONObject) {
    LaunchedEffect(state) { onSave(encode(state)) }
}
