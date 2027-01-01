package com.apex.muselive.core

import android.content.Context
import android.content.SharedPreferences
import java.util.UUID

/**
 * Configuracao do app. Chaves de API e tokens ficam criptografados
 * (CryptoBox/Android KeyStore); o resto e preferencia comum.
 */
class Prefs(context: Context) {
    private val sp: SharedPreferences =
        context.getSharedPreferences("muse_live", Context.MODE_PRIVATE)

    // ---- Provedor de IA (o Ikaro insere a propria chave nos Ajustes) ----
    var providerType: String
        get() = sp.getString("provider_type", "gemini") ?: "gemini"
        set(v) = sp.edit().putString("provider_type", v).apply()

    /** Base URL para provedores compativeis com OpenAI (Groq, OpenRouter...). */
    var providerBaseUrl: String
        get() = sp.getString("provider_base", "https://api.groq.com/openai/v1") ?: ""
        set(v) = sp.edit().putString("provider_base", v.trim()).apply()

    var providerModel: String
        get() = sp.getString("provider_model", "gemini-2.0-flash") ?: "gemini-2.0-flash"
        set(v) = sp.edit().putString("provider_model", v.trim()).apply()

    var providerApiKey: String
        get() = CryptoBox.decrypt(sp.getString("provider_key", "") ?: "")
        set(v) = sp.edit().putString("provider_key", CryptoBox.encrypt(v.trim())).apply()

    /** Segundo provedor opcional para fallback automatico. */
    var fallbackModel: String
        get() = sp.getString("fallback_model", "") ?: ""
        set(v) = sp.edit().putString("fallback_model", v.trim()).apply()

    var fallbackApiKey: String
        get() = CryptoBox.decrypt(sp.getString("fallback_key", "") ?: "")
        set(v) = sp.edit().putString("fallback_key", CryptoBox.encrypt(v.trim())).apply()

    // ---- Voz ----
    var voicePitch: Float
        get() = sp.getFloat("voice_pitch", 1.15f)
        set(v) = sp.edit().putFloat("voice_pitch", v.coerceIn(0.5f, 2.0f)).apply()

    var voiceRate: Float
        get() = sp.getFloat("voice_rate", 1.05f)
        set(v) = sp.edit().putFloat("voice_rate", v.coerceIn(0.5f, 2.0f)).apply()

    var voiceVolume: Float
        get() = sp.getFloat("voice_volume", 1.0f)
        set(v) = sp.edit().putFloat("voice_volume", v.coerceIn(0f, 1f)).apply()

    /** Ajuste fino de tonalidade em semitons (-6..+6), aplicado sobre o pitch. */
    var voiceSemitones: Float
        get() = sp.getFloat("voice_semitones", 0f)
        set(v) = sp.edit().putFloat("voice_semitones", v.coerceIn(-6f, 6f)).apply()

    var sentencePauseMs: Long
        get() = sp.getLong("sentence_pause", 180L)
        set(v) = sp.edit().putLong("sentence_pause", v.coerceIn(0L, 1500L)).apply()

    // ---- Live / chat ----
    var idlePhrasesEnabled: Boolean
        get() = sp.getBoolean("idle_phrases", true)
        set(v) = sp.edit().putBoolean("idle_phrases", v).apply()

    var idleIntervalSec: Int
        get() = sp.getInt("idle_interval", 75)
        set(v) = sp.edit().putInt("idle_interval", v.coerceIn(30, 600)).apply()

    var ownerName: String
        get() = sp.getString("owner_name", "Ikaro") ?: "Ikaro"
        set(v) = sp.edit().putString("owner_name", v.trim()).apply()

    // ---- Ponte de controle (painel) ----
    /** Token do servidor local/relay. Gerado no aparelho, nunca no codigo. */
    val controlToken: String
        get() {
            var token = CryptoBox.decrypt(sp.getString("control_token", "") ?: "")
            if (token.isEmpty()) {
                token = UUID.randomUUID().toString().replace("-", "")
                sp.edit().putString("control_token", CryptoBox.encrypt(token)).apply()
            }
            return token
        }

    var controlPort: Int
        get() = sp.getInt("control_port", 8765)
        set(v) = sp.edit().putInt("control_port", v.coerceIn(1024, 65535)).apply()

    /** URL do relay (ex.: backend do painel Base44). Vazio = desligado. */
    var relayUrl: String
        get() = sp.getString("relay_url", "") ?: ""
        set(v) = sp.edit().putString("relay_url", v.trim().trimEnd('/')).apply()

    var deviceName: String
        get() = sp.getString("device_name", "muse-live-celular") ?: "muse-live-celular"
        set(v) = sp.edit().putString("device_name", v.trim()).apply()

    // ---- Visao / acoes ----
    var visionEnabled: Boolean
        get() = sp.getBoolean("vision_enabled", true)
        set(v) = sp.edit().putBoolean("vision_enabled", v).apply()

    /** Largura maxima do screenshot enviado a IA (menor = mais rapido). */
    var screenshotMaxWidth: Int
        get() = sp.getInt("shot_width", 720)
        set(v) = sp.edit().putInt("shot_width", v.coerceIn(320, 1440)).apply()
}
