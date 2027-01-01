package com.apex.muselive.safety

import org.json.JSONObject

/** Acao que a IA/painel pode pedir para a ponte executar na tela. */
data class AgentAction(
    val type: Type,
    val x: Int = 0,
    val y: Int = 0,
    val x2: Int = 0,
    val y2: Int = 0,
    val text: String = "",
    val durationMs: Long = 300L
) {
    enum class Type { TAP, SWIPE, TYPE, BACK, HOME, OPEN_APP, SCREENSHOT, READ_SCREEN, NONE }

    companion object {
        /** Parse estrito: qualquer coisa fora do formato vira NONE. */
        fun fromJson(json: JSONObject): AgentAction {
            // "actionKind" quando vem dentro de um comando {"type":"action",...};
            // "type" quando a IA responde a acao pura.
            val rawType = json.optString("actionKind")
                .ifBlank { json.optString("type", "NONE") }
            val type = try {
                Type.valueOf(rawType.uppercase())
            } catch (_: Exception) {
                Type.NONE
            }
            return AgentAction(
                type = type,
                x = json.optInt("x", 0),
                y = json.optInt("y", 0),
                x2 = json.optInt("x2", 0),
                y2 = json.optInt("y2", 0),
                text = json.optString("text", "").take(500),
                durationMs = json.optLong("durationMs", 300L).coerceIn(50L, 2000L)
            )
        }

        /** Extrai a primeira acao JSON de uma resposta da IA, se houver. */
        fun extractFromAiText(text: String): AgentAction? {
            val start = text.indexOf('{')
            val end = text.lastIndexOf('}')
            if (start < 0 || end <= start) return null
            return try {
                val action = fromJson(JSONObject(text.substring(start, end + 1)))
                if (action.type == Type.NONE) null else action
            } catch (_: Exception) {
                null
            }
        }
    }
}
