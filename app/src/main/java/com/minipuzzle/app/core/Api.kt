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

    /** Records a clear locally and remembers it as not yet sent to the server (see RecordSync). */
    fun addWin(key: String) = synchronized(LOCK) {
        sp.edit()
            .putInt("wins_$key", wins(key) + 1)
            .putInt("pending_$key", sp.getInt("pending_$key", 0) + 1)
            .apply()
    }

    // ---- account (Begent SSO) ------------------------------------------------
    /** App session token issued by the puzzle server after SSO login; null when logged out. */
    var authToken: String?
        get() = sp.getString("auth_token", null)
        set(value) = sp.edit().apply { if (value == null) remove("auth_token") else putString("auth_token", value) }.apply()

    var userName: String?
        get() = sp.getString("user_name", null)
        set(value) = sp.edit().apply { if (value == null) remove("user_name") else putString("user_name", value) }.apply()

    /** Human-readable result of the last sync, e.g. "12월 28일 14:03 동기화 완료". */
    var lastSync: String?
        get() = sp.getString("last_sync", null)
        set(value) = sp.edit().apply { if (value == null) remove("last_sync") else putString("last_sync", value) }.apply()

    val loggedIn: Boolean get() = authToken != null

    private fun intsWithPrefix(prefix: String): Map<String, Int> =
        sp.all.mapNotNull { (k, v) -> if (k.startsWith(prefix) && v is Int) k.removePrefix(prefix) to v else null }.toMap()

    fun pendingWins(): Map<String, Int> = synchronized(LOCK) { intsWithPrefix("pending_").filterValues { it > 0 } }

    /** Applies a successful sync: [sent] deltas were added on the server, which now holds [serverTotals]. */
    fun applySync(sent: Map<String, Int>, serverTotals: Map<String, Int>) = synchronized(LOCK) {
        val r = RecordMerge.merge(intsWithPrefix("pending_"), sent, serverTotals)
        val e = sp.edit()
        for (k in intsWithPrefix("wins_").keys) e.remove("wins_$k")
        for (k in intsWithPrefix("pending_").keys) e.remove("pending_$k")
        for ((k, v) in r.wins) if (v > 0) e.putInt("wins_$k", v)
        for ((k, v) in r.pending) if (v > 0) e.putInt("pending_$k", v)
        e.apply()
    }

    /** After logout the local clears already belong to the account, so nothing is pending any more. */
    fun clearPending() = synchronized(LOCK) {
        val e = sp.edit()
        for (k in intsWithPrefix("pending_").keys) e.remove("pending_$k")
        e.apply()
    }

    companion object {
        private val LOCK = Any()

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
