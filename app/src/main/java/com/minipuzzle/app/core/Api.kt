package com.minipuzzle.app.core

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Persists the server address and win statistics. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("mini_puzzle", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = sp.getString("server_url", DEFAULT_URL) ?: DEFAULT_URL
        set(value) = sp.edit().putString("server_url", value.trim().trimEnd('/')).apply()

    fun wins(key: String): Int = sp.getInt("wins_$key", 0)

    fun addWin(key: String) {
        sp.edit().putInt("wins_$key", wins(key) + 1).apply()
    }

    companion object {
        /** Public puzzle server (nginx + Let's Encrypt in front of the Node server). */
        const val DEFAULT_URL = "https://game.begentgroup.com"
    }
}

object Api {
    suspend fun fetchPuzzle(baseUrl: String, game: GameType, level: Level): JSONObject =
        get("${baseUrl.trimEnd('/')}/api/puzzle/${game.key}?level=${level.key}")

    suspend fun health(baseUrl: String): JSONObject = get("${baseUrl.trimEnd('/')}/api/health")

    private suspend fun get(url: String): JSONObject = withContext(Dispatchers.IO) {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 5_000
        conn.readTimeout = 30_000
        try {
            val code = conn.responseCode
            if (code != 200) {
                val err = conn.errorStream?.bufferedReader()?.readText().orEmpty()
                throw IOException("HTTP $code $err")
            }
            JSONObject(conn.inputStream.bufferedReader(Charsets.UTF_8).readText())
        } finally {
            conn.disconnect()
        }
    }
}
