package com.apex.muselive

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import com.apex.muselive.character.Emotion
import com.apex.muselive.character.ProceduralCharacterView
import com.apex.muselive.live.LiveListener
import com.apex.muselive.live.LiveService
import com.apex.muselive.settings.SettingsActivity
import com.apex.muselive.shizuku.ShizukuManager

/**
 * Tela da live: SOMENTE a personagem, tela cheia, sem botoes aparentes.
 * E esta tela que o dono compartilha/espelha na live do TikTok.
 *
 * Gestos escondidos (nao aparecem para o publico):
 * - pressao longa no canto superior esquerdo: abre os Ajustes;
 * - toque duplo no centro: a Muse acena e cumprimenta;
 * - arrastar para cima a partir de baixo: abre os Ajustes.
 */
class MainActivity : Activity(), LiveListener {

    private lateinit var character: ProceduralCharacterView
    private var downX = 0f
    private var downY = 0f
    private var downAtMs = 0L
    private var lastTapMs = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        character = ProceduralCharacterView(this)
        setContentView(character)
        hideSystemBars()

        ShizukuManager.init(this)
        ShizukuManager.bindBridge(this)
        requestNotificationPermissionIfNeeded()
        startService(Intent(this, LiveService::class.java))
    }

    override fun onResume() {
        super.onResume()
        LiveService.uiListener = this
        hideSystemBars()
    }

    override fun onPause() {
        if (LiveService.uiListener === this) LiveService.uiListener = null
        super.onPause()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.x
                downY = event.y
                downAtMs = System.currentTimeMillis()
            }
            MotionEvent.ACTION_UP -> {
                val heldMs = System.currentTimeMillis() - downAtMs
                val inCorner = downX < width() * 0.22f && downY < height() * 0.16f
                val swipedUp = downY - event.y > height() * 0.28f
                when {
                    inCorner && heldMs > 700 -> openSettings()
                    swipedUp -> openSettings()
                    heldMs < 300 -> {
                        val now = System.currentTimeMillis()
                        if (now - lastTapMs < 380) {
                            character.wave()
                            LiveService.instance?.engine()
                                ?.say("Oi, gente! Eu sou a Muse, ao vivo com voces!", Emotion.EXCITED)
                        }
                        lastTapMs = now
                        // Olhar segue o toque: parece que ela olha para quem tocou.
                        character.setGaze(
                            (event.x / width()) * 2f - 1f,
                            (event.y / height()) * 2f - 1f
                        )
                    }
                }
            }
        }
        return true
    }

    private fun width(): Float = character.width.toFloat().coerceAtLeast(1f)
    private fun height(): Float = character.height.toFloat().coerceAtLeast(1f)

    private fun openSettings() {
        startActivity(Intent(this, SettingsActivity::class.java))
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let { controller ->
                controller.hide(WindowInsets.Type.systemBars())
                controller.systemBarsBehavior =
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility =
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7)
        }
    }

    // ---- Eventos do motor da live ----
    override fun onEmotion(emotion: Emotion, intensity: Float) {
        runOnUiThread { character.setEmotion(emotion, intensity) }
    }

    override fun onSpeakingLevel(level: Float) {
        character.setSpeakingLevel(level)
    }

    override fun onWave() {
        runOnUiThread { character.wave() }
    }

    override fun onStatus(status: String) {
        // Sem texto na tela da live: status vai para o painel/log.
    }
}
