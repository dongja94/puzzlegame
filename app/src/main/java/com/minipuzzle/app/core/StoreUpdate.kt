package com.minipuzzle.app.core

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * "New version" notice from Begent Store (spec: https://store.begentgroup.com/docs/update-api).
 * Checks at most every 12 hours; any failure is ignored silently.
 */
object StoreUpdate {
    private const val STORE = "https://store.begentgroup.com"
    private const val SLUG = "app-40a580"
    private const val INTERVAL_MS = 12 * 3600_000L

    data class Update(val version: String, val notes: String, val pageUrl: String)

    /** Update to offer the user, or null; observed by Compose. */
    var available by mutableStateOf<Update?>(null)
        private set

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun check(context: Context) {
        val app = context.applicationContext
        val sp = app.getSharedPreferences("store_update", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (now - sp.getLong("checked_at", 0) < INTERVAL_MS) return
        val current = runCatching { app.packageManager.getPackageInfo(app.packageName, 0).versionName }.getOrNull() ?: return
        scope.launch {
            try {
                val url = URL("$STORE/api/v1/apps/$SLUG/version?platform=android&current=" + URLEncoder.encode(current, "UTF-8"))
                val conn = (url.openConnection() as HttpURLConnection).apply { connectTimeout = 5000; readTimeout = 5000 }
                try {
                    if (conn.responseCode != 200) return@launch
                    val json = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                    sp.edit().putLong("checked_at", now).apply()
                    if (!json.optBoolean("update_available")) return@launch
                    val latest = json.getJSONObject("latest")
                    val version = latest.getString("version")
                    if (sp.getString("skipped", null) == version) return@launch
                    val update = Update(version, latest.optString("notes"), latest.optString("page_url").ifBlank { json.getString("page_url") })
                    withContext(Dispatchers.Main) { available = update }
                } finally {
                    conn.disconnect()
                }
            } catch (_: Exception) { /* ignore: try again next time */ }
        }
    }

    /** Opens the store page in the system browser (an in-app WebView can't download the APK). */
    fun open(context: Context) {
        val u = available ?: return
        available = null
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u.pageUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    /** "나중에": don't ask again about this version. */
    fun skip(context: Context) {
        val u = available ?: return
        available = null
        context.getSharedPreferences("store_update", Context.MODE_PRIVATE).edit().putString("skipped", u.version).apply()
    }
}
