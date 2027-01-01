package com.apex.muselive.core

import android.content.Context
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Log circular em arquivo interno: toda acao da ponte fica registrada. */
object AppLog {
    private const val MAX_BYTES = 256 * 1024
    private var file: File? = null
    private val fmt = SimpleDateFormat("MM-dd HH:mm:ss", Locale.US)

    fun init(context: Context) {
        file = File(context.filesDir, "muse-live.log")
    }

    @Synchronized
    fun log(tag: String, message: String) {
        Log.i("MuseLive/$tag", message)
        val f = file ?: return
        try {
            if (f.exists() && f.length() > MAX_BYTES) {
                val tail = f.readText().takeLast(MAX_BYTES / 2)
                f.writeText(tail)
            }
            f.appendText("${fmt.format(Date())} [$tag] $message\n")
        } catch (_: Exception) {
            // Log nunca pode derrubar a live.
        }
    }

    fun tail(maxChars: Int = 4000): String = try {
        file?.readText()?.takeLast(maxChars) ?: ""
    } catch (_: Exception) {
        ""
    }
}
