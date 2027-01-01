package com.apex.muselive.voice

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.apex.muselive.ai.SentenceSplitter
import com.apex.muselive.core.AppLog
import com.apex.muselive.core.Prefs
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.pow
import kotlin.math.sin

/**
 * Voz da Muse Live com TTS do Android (pt-BR), frase por frase para
 * comecar a falar rapido. Enquanto fala, emite nivel 0..1 para a boca
 * da personagem acompanhar. Ajustes: pitch, velocidade, volume,
 * tonalidade fina em semitons e pausa entre frases.
 */
class VoiceEngine(
    context: Context,
    private val prefs: Prefs,
    private val onSpeakingLevel: (Float) -> Unit,
    private val onSpeakingChanged: (Boolean) -> Unit = {}
) {
    @Volatile private var tts: TextToSpeech? = null
    @Volatile private var ready = false
    private val speaking = AtomicBoolean(false)
    private val ticker = Executors.newSingleThreadExecutor()
    @Volatile private var utteranceCounter = 0

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val engine = tts
                val result = engine?.setLanguage(Locale("pt", "BR"))
                if (result == TextToSpeech.LANG_MISSING_DATA ||
                    result == TextToSpeech.LANG_NOT_SUPPORTED
                ) {
                    AppLog.log("voice", "pt-BR nao instalado no TTS; usando padrao do aparelho")
                }
                engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) = setSpeaking(true)
                    override fun onDone(utteranceId: String?) {
                        // So desliga quando a fila esvazia de verdade.
                        if (engine?.isSpeaking != true) setSpeaking(false)
                    }
                    @Deprecated("deprecated")
                    override fun onError(utteranceId: String?) = setSpeaking(false)
                    override fun onError(utteranceId: String?, errorCode: Int) =
                        setSpeaking(false)
                })
                ready = true
                AppLog.log("voice", "TTS pronto")
            } else {
                AppLog.log("voice", "TTS falhou ao iniciar: $status")
            }
        }
    }

    val isReady: Boolean get() = ready
    val isSpeaking: Boolean get() = speaking.get()

    private fun setSpeaking(value: Boolean) {
        if (speaking.compareAndSet(!value, value)) {
            onSpeakingChanged(value)
            if (value) startMouthTicker() else onSpeakingLevel(0f)
        }
    }

    /** Envelope de boca enquanto o TTS fala (suave, sem travar a UI). */
    private fun startMouthTicker() {
        ticker.execute {
            val started = System.currentTimeMillis()
            while (speaking.get()) {
                val t = (System.currentTimeMillis() - started) / 1000f
                // Mistura de senos = abertura variada, parecida com fala.
                val level = (0.45f + 0.35f * sin(t * 11f) + 0.20f * sin(t * 23f + 1.3f))
                    .coerceIn(0.08f, 1f)
                onSpeakingLevel(level)
                Thread.sleep(45)
            }
            onSpeakingLevel(0f)
        }
    }

    /** Fala o texto frase por frase. Retorna false se o TTS nao estiver pronto. */
    fun speak(text: String, flush: Boolean = false): Boolean {
        val engine = tts
        if (!ready || engine == null) {
            AppLog.log("voice", "TTS ainda nao pronto; fala descartada")
            return false
        }
        applySettings(engine)
        val sentences = SentenceSplitter.split(text)
        if (sentences.isEmpty()) return false
        sentences.forEachIndexed { index, sentence ->
            val mode = if (flush && index == 0) {
                TextToSpeech.QUEUE_FLUSH
            } else {
                TextToSpeech.QUEUE_ADD
            }
            val params = Bundle().apply {
                putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, prefs.voiceVolume)
            }
            engine.speak(sentence, mode, params, "muse-${utteranceCounter++}")
            if (prefs.sentencePauseMs > 0 && index < sentences.lastIndex) {
                engine.playSilentUtterance(
                    prefs.sentencePauseMs, TextToSpeech.QUEUE_ADD, "pause-${utteranceCounter++}"
                )
            }
        }
        return true
    }

    fun stop() {
        tts?.stop()
        setSpeaking(false)
    }

    fun shutdown() {
        stop()
        tts?.shutdown()
        ticker.shutdownNow()
    }

    private fun applySettings(engine: TextToSpeech) {
        val semitoneFactor = 2.0.pow(prefs.voiceSemitones / 12.0).toFloat()
        engine.setPitch((prefs.voicePitch * semitoneFactor).coerceIn(0.5f, 2.0f))
        engine.setSpeechRate(prefs.voiceRate)
    }
}
