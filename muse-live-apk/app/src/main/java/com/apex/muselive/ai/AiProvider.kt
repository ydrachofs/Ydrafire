package com.apex.muselive.ai

import com.apex.muselive.character.Emotion

data class AiRequest(
    val systemPrompt: String,
    val userPrompt: String,
    /** JPEG em base64 para provedores com visao; null = so texto. */
    val imageJpegBase64: String? = null,
    val maxTokens: Int = 220,
    val temperature: Double = 0.85
)

data class AiReply(
    val text: String,
    val emotion: Emotion,
    val intensity: Float,
    val providerName: String,
    val latencyMs: Long
)

interface AiProvider {
    val name: String
    /** Bloqueante: chamar em thread de fundo. Lanca excecao em erro. */
    fun complete(request: AiRequest): String
}

/**
 * A IA comeca a resposta com [emotion:happy:0.8] para controlar o rosto.
 * O marcador e removido antes de falar/mostrar. Classe pura, testavel.
 */
object EmotionParser {
    private val pattern = Regex(
        """^\s*\[emotion:([a-zA-Z_]+)(?::([0-9]*\.?[0-9]+))?\]\s*"""
    )

    data class Parsed(val text: String, val emotion: Emotion, val intensity: Float)

    fun parse(raw: String): Parsed {
        val match = pattern.find(raw)
            ?: return Parsed(raw.trim(), Emotion.NEUTRAL, 0.6f)
        val emotion = Emotion.fromName(match.groupValues[1])
        val intensity = match.groupValues[2].toFloatOrNull()?.coerceIn(0f, 1f) ?: 0.7f
        return Parsed(raw.substring(match.range.last + 1).trim(), emotion, intensity)
    }
}

/** Quebra a fala em frases curtas: a voz comeca antes da resposta inteira. */
object SentenceSplitter {
    fun split(text: String): List<String> {
        val clean = text.replace(Regex("\\s+"), " ").trim()
        if (clean.isEmpty()) return emptyList()
        val parts = mutableListOf<String>()
        val current = StringBuilder()
        for (ch in clean) {
            current.append(ch)
            if (ch in ".!?…" && current.length >= 12) {
                parts.add(current.toString().trim())
                current.clear()
            }
        }
        if (current.isNotBlank()) parts.add(current.toString().trim())
        // Frases longas demais atrasam a boca: corta em virgulas.
        return parts.flatMap { part ->
            if (part.length <= 140) listOf(part)
            else part.split(", ").fold(mutableListOf<String>()) { acc, chunk ->
                if (acc.isEmpty() || acc.last().length + chunk.length > 120) acc.add(chunk)
                else acc[acc.lastIndex] = acc.last() + ", " + chunk
                acc
            }
        }.filter { it.isNotBlank() }
    }
}
