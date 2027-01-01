package com.apex.muselive.character

/** Emocoes que a IA pode comandar na personagem. */
enum class Emotion {
    NEUTRAL, HAPPY, EXCITED, SHY, SURPRISED, THINKING, SAD, LOVE, SLEEPY, ANGRY;

    companion object {
        fun fromName(name: String?): Emotion = try {
            valueOf((name ?: "NEUTRAL").uppercase())
        } catch (_: Exception) {
            NEUTRAL
        }
    }
}

/**
 * Estado facial/corporal num instante. A IA muda emocao+intensidade;
 * o renderizador interpola e soma vida procedural (piscar, respirar,
 * olhar, balanco do corpo) e a boca segue o nivel da voz.
 */
data class FaceState(
    val emotion: Emotion = Emotion.NEUTRAL,
    val intensity: Float = 0.6f,
    /** 0 = boca fechada, 1 = boca bem aberta (nivel da fala). */
    val mouthOpen: Float = 0f,
    /** Direcao do olhar: -1..1 em x/y. */
    val gazeX: Float = 0f,
    val gazeY: Float = 0f,
    /** Aceno com a mao (presente/seguidor novo). */
    val waving: Boolean = false
)
