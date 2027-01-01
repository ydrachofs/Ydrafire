package com.apex.muselive.net

import com.apex.muselive.ai.HttpJson
import com.apex.muselive.core.AppLog
import com.apex.muselive.core.Prefs
import com.apex.muselive.live.LiveEngine
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Ponte com o painel na nuvem (Base44): como o painel nao alcanca o
 * celular atras do NAT, o app busca comandos no relay a cada 2s e
 * devolve o status. Contrato em docs/PROTOCOLO.md e docs/BASE44-PAINEL.md.
 */
class RelayPoller(
    private val prefs: Prefs,
    private val engine: LiveEngine
) {
    private val running = AtomicBoolean(false)
    private val worker = Executors.newSingleThreadExecutor()

    fun start() {
        if (prefs.relayUrl.isBlank()) return
        if (!running.compareAndSet(false, true)) return
        worker.execute { loop() }
        AppLog.log("relay", "buscando comandos em ${prefs.relayUrl}")
    }

    fun stop() {
        running.set(false)
        worker.shutdownNow()
    }

    private fun loop() {
        var backoffMs = 2_000L
        while (running.get()) {
            try {
                pollOnce()
                backoffMs = 2_000L
                Thread.sleep(2_000L)
            } catch (_: InterruptedException) {
                break
            } catch (e: Exception) {
                AppLog.log("relay", "falha: ${e.message}; tentando em ${backoffMs}ms")
                Thread.sleep(backoffMs)
                backoffMs = (backoffMs * 2).coerceAtMost(30_000L)
            }
        }
    }

    private fun pollOnce() {
        val device = URLEncoder.encode(prefs.deviceName, "UTF-8")
        val headers = mapOf("X-Muse-Token" to prefs.controlToken)
        val text = HttpJson.get("${prefs.relayUrl}/commands?device=$device", headers)
        val commands: JSONArray = try {
            JSONObject(text).optJSONArray("commands") ?: JSONArray()
        } catch (_: Exception) {
            JSONArray(text)
        }
        for (i in 0 until commands.length()) {
            val command = commands.optJSONObject(i) ?: continue
            engine.handleCommand(command) { /* resposta volta no proximo status */ }
        }
        // Status de volta para o painel mostrar fila/provedor/ponte.
        val status = engine.statusJson().put("device", prefs.deviceName)
        HttpJson.post("${prefs.relayUrl}/status", headers, status)
    }
}
