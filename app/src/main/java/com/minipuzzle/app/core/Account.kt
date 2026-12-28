package com.minipuzzle.app.core

import android.content.Context
import android.net.Uri
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Begent SSO login through a Custom Tab (Authorization Code + PKCE); the puzzle server exchanges the code. */
object SsoLogin {
    private const val ISSUER = "https://sso.begentgroup.com"
    const val CLIENT_ID = "puzzlegame"
    const val REDIRECT = "com.minipuzzle.app:/oauth/callback"
    const val ACCOUNT_URL = "$ISSUER/account"

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    private fun rand(n: Int = 32) = b64(ByteArray(n).also { SecureRandom().nextBytes(it) })

    fun start(ctx: Context) {
        val verifier = rand()
        val state = rand(16)
        val challenge = b64(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
        ctx.getSharedPreferences("sso", Context.MODE_PRIVATE).edit()
            .putString("verifier", verifier).putString("state", state).apply()
        val uri = Uri.parse("$ISSUER/authorize").buildUpon()
            .appendQueryParameter("client_id", CLIENT_ID)
            .appendQueryParameter("redirect_uri", REDIRECT)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("scope", "openid profile email")
            .appendQueryParameter("state", state)
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("code_challenge_method", "S256")
            .build()
        openTab(ctx, uri)
    }

    fun openTab(ctx: Context, uri: Uri) {
        CustomTabsIntent.Builder().build().launchUrl(ctx, uri)
    }

    sealed interface Callback {
        data class Code(val code: String, val verifier: String) : Callback
        data class Error(val message: String) : Callback
    }

    /** Returns null when [data] is not our redirect. */
    fun handleCallback(ctx: Context, data: Uri?): Callback? {
        if (data == null || !data.toString().startsWith(REDIRECT)) return null
        val p = ctx.getSharedPreferences("sso", Context.MODE_PRIVATE)
        val expected = p.getString("state", null)
        val verifier = p.getString("verifier", null)
        data.getQueryParameter("error")?.let {
            p.edit().clear().apply()
            return Callback.Error(if (it == "access_denied") "로그인을 취소했어요" else "로그인 실패: $it")
        }
        if (expected == null || verifier == null || data.getQueryParameter("state") != expected) {
            return Callback.Error("로그인 요청 정보가 맞지 않아요. 다시 시도해 주세요.")
        }
        val code = data.getQueryParameter("code") ?: return Callback.Error("로그인 코드가 없어요")
        p.edit().clear().apply()
        return Callback.Code(code, verifier)
    }
}

/** Account state shared with the UI, plus the calls to the puzzle server. */
object Account {
    /** Logged-in user's display name (null = logged out); observed by Compose. */
    var userName by mutableStateOf<String?>(null)
        private set
    var lastSync by mutableStateOf<String?>(null)
        private set
    var syncing by mutableStateOf(false)
        private set
    /** Bumped whenever local clear records change because of a sync, so screens re-read them. */
    var recordsVersion by mutableIntStateOf(0)
        private set
    /** One-off message for the user (shown as a toast by MainActivity). */
    var message by mutableStateOf<String?>(null)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val syncLock = Mutex()

    fun load(prefs: Prefs) {
        userName = if (prefs.loggedIn) prefs.userName ?: "Begent 사용자" else null
        lastSync = prefs.lastSync
    }

    /** Finishes the SSO login: the server exchanges the code and returns its own session token. */
    fun completeLogin(prefs: Prefs, code: String, verifier: String) {
        scope.launch {
            try {
                val body = JSONObject().put("code", code).put("code_verifier", verifier).put("redirect_uri", SsoLogin.REDIRECT)
                val r = request(prefs.serverUrl, "POST", "/api/auth/sso/exchange", null, body)
                val token = r.getString("token")
                val user = r.optJSONObject("user")
                val name = user?.optString("name")?.takeIf { it.isNotBlank() }
                    ?: user?.optString("username")?.takeIf { it.isNotBlank() } ?: "Begent 사용자"
                prefs.authToken = token
                prefs.userName = name
                withContext(Dispatchers.Main) { userName = name }
                message = "$name 님, 로그인했어요"
                sync(prefs)
            } catch (e: Exception) {
                message = "로그인 실패: ${e.message}"
            }
        }
    }

    fun syncInBackground(prefs: Prefs) {
        if (!prefs.loggedIn) return
        scope.launch { sync(prefs) }
    }

    /** Sends pending clears and takes the account's totals. Returns true on success. */
    suspend fun sync(prefs: Prefs): Boolean = syncLock.withLock {
        val token = prefs.authToken ?: return false
        withContext(Dispatchers.Main) { syncing = true }
        val ok = try {
            val sent = prefs.pendingWins()
            val add = JSONObject().apply { for ((k, v) in sent) put(k, v) }
            val r = request(prefs.serverUrl, "POST", "/api/records/sync", token, JSONObject().put("add", add))
            val rec = r.optJSONObject("records") ?: JSONObject()
            val totals = rec.keys().asSequence().associateWith { rec.optInt(it) }
            prefs.applySync(sent, totals)
            prefs.lastSync = "${now()} 동기화 완료"
            true
        } catch (e: Unauthorized) {
            // the session is gone (expired, or the account was deleted): log out locally, keep pending clears
            prefs.authToken = null
            prefs.userName = null
            prefs.lastSync = null
            withContext(Dispatchers.Main) { userName = null }
            message = "로그인이 만료됐어요. 다시 로그인해 주세요."
            false
        } catch (e: Exception) {
            prefs.lastSync = "${now()} 동기화 실패 (${e.message})"
            false
        }
        withContext(Dispatchers.Main) {
            syncing = false
            lastSync = prefs.lastSync
            recordsVersion++
        }
        ok
    }

    fun logout(prefs: Prefs) {
        val token = prefs.authToken
        prefs.authToken = null
        prefs.userName = null
        prefs.lastSync = null
        prefs.clearPending()
        userName = null
        lastSync = null
        if (token != null) scope.launch { runCatching { request(prefs.serverUrl, "POST", "/auth/logout", token, JSONObject()) } }
    }

    private fun now() = SimpleDateFormat("M월 d일 HH:mm", Locale.KOREA).format(Date())

    private class Unauthorized : IOException("401")

    private suspend fun request(base: String, method: String, path: String, token: String?, body: JSONObject?): JSONObject =
        withContext(Dispatchers.IO) {
            val conn = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
            conn.connectTimeout = 8_000
            conn.readTimeout = 20_000
            conn.requestMethod = method
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            try {
                if (body != null) {
                    conn.doOutput = true
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                }
                val code = conn.responseCode
                if (code == 401 && token != null) throw Unauthorized()
                val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.readText().orEmpty()
                if (code !in 200..299) {
                    val err = runCatching { JSONObject(text).optString("error") }.getOrNull()
                    throw IOException(err?.takeIf { it.isNotBlank() } ?: "HTTP $code")
                }
                if (text.isBlank()) JSONObject() else JSONObject(text)
            } finally {
                conn.disconnect()
            }
        }
}
