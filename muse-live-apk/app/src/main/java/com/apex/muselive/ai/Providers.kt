package com.apex.muselive.ai

import com.apex.muselive.core.AppLog
import com.apex.muselive.core.Prefs
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** HTTP minimo com HttpURLConnection: sem dependencia extra no APK. */
internal object HttpJson {
    fun post(url: String, headers: Map<String, String>, body: JSONObject): JSONObject {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 12_000
            readTimeout = 45_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            headers.forEach { (k, v) -> setRequestProperty(k, v) }
        }
        try {
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val text = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code: ${text.take(300)}")
            }
            return JSONObject(text)
        } finally {
            connection.disconnect()
        }
    }

    fun get(url: String, headers: Map<String, String>): String {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 20_000
            headers.forEach { (k, v) -> setRequestProperty(k, v) }
        }
        try {
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val text = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) throw IllegalStateException("HTTP $code: ${text.take(300)}")
            return text
        } finally {
            connection.disconnect()
        }
    }
}

/** Gemini (Google AI Studio): texto + visao, chave do proprio usuario. */
class GeminiProvider(
    private val model: String,
    private val apiKey: String
) : AiProvider {
    override val name: String = "Gemini/$model"

    override fun complete(request: AiRequest): String {
        require(apiKey.isNotBlank()) { "chave Gemini nao configurada nos Ajustes" }
        val parts = JSONArray().put(JSONObject().put("text", request.userPrompt))
        if (request.imageJpegBase64 != null) {
            parts.put(
                JSONObject().put(
                    "inline_data",
                    JSONObject()
                        .put("mime_type", "image/jpeg")
                        .put("data", request.imageJpegBase64)
                )
            )
        }
        val body = JSONObject()
            .put(
                "system_instruction",
                JSONObject().put(
                    "parts",
                    JSONArray().put(JSONObject().put("text", request.systemPrompt))
                )
            )
            .put("contents", JSONArray().put(JSONObject().put("parts", parts)))
            .put(
                "generationConfig",
                JSONObject()
                    .put("temperature", request.temperature)
                    .put("maxOutputTokens", request.maxTokens)
            )
        val url = "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent"
        val json = HttpJson.post(url, mapOf("x-goog-api-key" to apiKey), body)
        return json.getJSONArray("candidates")
            .getJSONObject(0)
            .getJSONObject("content")
            .getJSONArray("parts")
            .getJSONObject(0)
            .getString("text")
    }
}

/**
 * Qualquer provedor compativel com a API da OpenAI:
 * Groq, OpenRouter, Cerebras, Mistral, Together etc. (base URL editavel).
 */
class OpenAiCompatibleProvider(
    private val baseUrl: String,
    private val model: String,
    private val apiKey: String
) : AiProvider {
    override val name: String = "OpenAI-compat/$model"

    override fun complete(request: AiRequest): String {
        require(apiKey.isNotBlank()) { "chave do provedor nao configurada nos Ajustes" }
        val userContent: Any = if (request.imageJpegBase64 == null) {
            request.userPrompt
        } else {
            JSONArray()
                .put(JSONObject().put("type", "text").put("text", request.userPrompt))
                .put(
                    JSONObject().put("type", "image_url").put(
                        "image_url",
                        JSONObject().put(
                            "url",
                            "data:image/jpeg;base64,${request.imageJpegBase64}"
                        )
                    )
                )
        }
        val body = JSONObject()
            .put("model", model)
            .put("temperature", request.temperature)
            .put("max_tokens", request.maxTokens)
            .put(
                "messages",
                JSONArray()
                    .put(JSONObject().put("role", "system").put("content", request.systemPrompt))
                    .put(JSONObject().put("role", "user").put("content", userContent))
            )
        val json = HttpJson.post(
            baseUrl.trimEnd('/') + "/chat/completions",
            mapOf("Authorization" to "Bearer $apiKey"),
            body
        )
        return json.getJSONArray("choices")
            .getJSONObject(0)
            .getJSONObject("message")
            .getString("content")
    }
}

/** Cadeia de provedores: se o principal falhar/limitar, tenta o proximo. */
class AiBrain(private val prefs: Prefs) {

    private fun providers(): List<AiProvider> {
        val list = mutableListOf<AiProvider>()
        if (prefs.providerType == "openai") {
            list.add(
                OpenAiCompatibleProvider(
                    prefs.providerBaseUrl, prefs.providerModel, prefs.providerApiKey
                )
            )
        } else {
            list.add(GeminiProvider(prefs.providerModel, prefs.providerApiKey))
        }
        if (prefs.fallbackModel.isNotBlank() && prefs.fallbackApiKey.isNotBlank()) {
            // Fallback sempre no formato compativel com OpenAI (Groq etc.).
            list.add(
                OpenAiCompatibleProvider(
                    prefs.providerBaseUrl, prefs.fallbackModel, prefs.fallbackApiKey
                )
            )
        }
        return list
    }

    /** Bloqueante: chamar em thread de fundo. */
    fun reply(request: AiRequest): AiReply {
        val started = System.currentTimeMillis()
        var lastError: Exception? = null
        for (provider in providers()) {
            try {
                val raw = provider.complete(request)
                val parsed = EmotionParser.parse(raw)
                return AiReply(
                    text = parsed.text,
                    emotion = parsed.emotion,
                    intensity = parsed.intensity,
                    providerName = provider.name,
                    latencyMs = System.currentTimeMillis() - started
                )
            } catch (e: Exception) {
                lastError = e
                AppLog.log("ai", "${provider.name} falhou: ${e.message}")
            }
        }
        throw lastError ?: IllegalStateException("nenhum provedor configurado")
    }
}
