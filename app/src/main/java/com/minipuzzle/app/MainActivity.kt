package com.minipuzzle.app

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.LaunchedEffect
import com.minipuzzle.app.core.Account
import com.minipuzzle.app.core.Prefs
import com.minipuzzle.app.core.SsoLogin
import com.minipuzzle.app.ui.MiniPuzzleTheme

class MainActivity : ComponentActivity() {
    private val prefs by lazy { Prefs(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Account.load(prefs)
        if (!handleSso(intent)) Account.syncInBackground(prefs)
        setContent {
            MiniPuzzleTheme {
                PuzzleApp()
                val msg = Account.message
                LaunchedEffect(msg) {
                    if (msg != null) {
                        Toast.makeText(this@MainActivity, msg, Toast.LENGTH_SHORT).show()
                        Account.message = null
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleSso(intent)
    }

    /** Handles the SSO redirect (com.minipuzzle.app:/oauth/callback?code=…); returns true if it was one. */
    private fun handleSso(intent: Intent?): Boolean {
        when (val cb = SsoLogin.handleCallback(this, intent?.data)) {
            null -> return false
            is SsoLogin.Callback.Code -> Account.completeLogin(prefs, cb.code, cb.verifier)
            is SsoLogin.Callback.Error -> Account.message = cb.message
        }
        return true
    }
}
