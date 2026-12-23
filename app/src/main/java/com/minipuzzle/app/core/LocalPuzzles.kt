package com.minipuzzle.app.core

import com.minipuzzle.app.arrow.ArrowGen
import com.minipuzzle.app.oneline.OneLineGen
import com.minipuzzle.app.blocks.BlocksGen
import com.minipuzzle.app.parking.ParkingGen
import com.minipuzzle.app.poly.PolyGen
import com.minipuzzle.app.tangram.TangramGen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlin.random.Random

/** Common shape of a game whose puzzles are generated on the device. */
interface LocalGenerator {
    /** Short rules text shown on the level screen. */
    val rules: String

    /** One line describing what [level] means for this game. */
    fun levelInfo(level: Level): String

    /** Builds a new puzzle (already checked to be solvable). Runs off the main thread. */
    fun generate(level: Level, rnd: Random): JSONObject
}

object LocalPuzzles {
    fun generator(game: GameType): LocalGenerator = when (game) {
        GameType.PARKING -> ParkingGen
        GameType.TANGRAM -> TangramGen
        GameType.POLY -> PolyGen
        GameType.ARROW -> ArrowGen
        GameType.ONELINE -> OneLineGen
        GameType.BLOCKS -> BlocksGen
        else -> error("${game.key} is not a local game")
    }

    fun rules(game: GameType): String = generator(game).rules

    fun levelInfo(game: GameType, level: Level): String = generator(game).levelInfo(level)

    suspend fun generate(game: GameType, level: Level, seed: Long = System.nanoTime()): JSONObject =
        withContext(Dispatchers.Default) { generator(game).generate(level, Random(seed)) }
}
