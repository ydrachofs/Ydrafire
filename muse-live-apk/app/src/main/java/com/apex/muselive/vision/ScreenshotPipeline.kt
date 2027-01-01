package com.apex.muselive.vision

import android.graphics.Bitmap
import android.util.Base64
import com.apex.muselive.accessibility.MuseAccessibilityService
import com.apex.muselive.core.AppLog
import com.apex.muselive.shizuku.ShizukuManager
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

data class ShotResult(
    val jpegBase64: String,
    val width: Int,
    val height: Int,
    val source: String,
    val latencyMs: Long,
    /** True se a tela nao mudou desde o ultimo screenshot (economiza IA). */
    val unchanged: Boolean
)

/**
 * Screenshot otimizado para nao atrasar a live:
 * 1) tenta Acessibilidade (nativo, sem processo externo);
 * 2) cai para Shizuku `screencap` se disponivel;
 * 3) reduz para a largura configurada e comprime JPEG;
 * 4) detecta tela repetida por hash e avisa para nao chamar a IA de novo.
 * Roda fora da thread principal; nunca bloqueia a personagem/voz.
 */
object ScreenshotPipeline {
    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var lastHash: String = ""

    fun captureAsync(maxWidth: Int, onResult: (ShotResult?) -> Unit) {
        executor.execute {
            val started = System.currentTimeMillis()
            val bitmapAndSource = captureBitmap()
            if (bitmapAndSource == null) {
                onResult(null)
                return@execute
            }
            val (bitmap, source) = bitmapAndSource
            try {
                val scaled = scaleDown(bitmap, maxWidth)
                val bytes = ByteArrayOutputStream().use { out ->
                    scaled.compress(Bitmap.CompressFormat.JPEG, 68, out)
                    out.toByteArray()
                }
                val hash = MessageDigest.getInstance("SHA-256")
                    .digest(bytes).joinToString("") { "%02x".format(it) }
                val unchanged = hash == lastHash
                lastHash = hash
                val result = ShotResult(
                    jpegBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP),
                    width = scaled.width,
                    height = scaled.height,
                    source = source,
                    latencyMs = System.currentTimeMillis() - started,
                    unchanged = unchanged
                )
                AppLog.log(
                    "vision",
                    "screenshot ${result.width}x${result.height} via $source " +
                        "em ${result.latencyMs}ms unchanged=$unchanged"
                )
                if (scaled !== bitmap) scaled.recycle()
                onResult(result)
            } catch (e: Exception) {
                AppLog.log("vision", "falha no screenshot: ${e.message}")
                onResult(null)
            } finally {
                bitmap.recycle()
            }
        }
    }

    private fun captureBitmap(): Pair<Bitmap, String>? {
        MuseAccessibilityService.instance?.let { service ->
            val latch = CountDownLatch(1)
            var bitmap: Bitmap? = null
            service.takeScreenshotBitmap {
                bitmap = it
                latch.countDown()
            }
            if (latch.await(3, TimeUnit.SECONDS) && bitmap != null) {
                return bitmap!! to "acessibilidade"
            }
        }
        if (ShizukuManager.isReady()) {
            val base64 = ShizukuManager.execBlocking("screencap -p | base64 -w 0", 6000L)
            if (!base64.isNullOrBlank()) {
                val bytes = Base64.decode(base64.trim(), Base64.DEFAULT)
                val bitmap = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (bitmap != null) return bitmap to "shizuku"
            }
        }
        return null
    }

    private fun scaleDown(bitmap: Bitmap, maxWidth: Int): Bitmap {
        if (bitmap.width <= maxWidth) return bitmap
        val ratio = maxWidth.toFloat() / bitmap.width
        val height = (bitmap.height * ratio).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bitmap, maxWidth, height, true)
    }
}
