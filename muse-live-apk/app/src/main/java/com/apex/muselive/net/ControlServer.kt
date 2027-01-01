package com.apex.muselive.net

import com.apex.muselive.core.AppLog
import com.apex.muselive.core.Prefs
import com.apex.muselive.live.LiveEngine
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Servidor de controle local (mesma rede Wi-Fi): o painel no navegador
 * ou o coletor de chat mandam comandos JSON com o token do aparelho.
 * Endpoints: GET /status, POST /command, POST /chat, POST /say.
 * Protocolo completo em docs/PROTOCOLO.md.
 */
class ControlServer(
    private val prefs: Prefs,
    private val engine: LiveEngine
) {
    private val running = AtomicBoolean(false)
    private val pool = Executors.newCachedThreadPool()
    @Volatile private var serverSocket: ServerSocket? = null

    fun start() {
        if (!running.compareAndSet(false, true)) return
        pool.execute {
            try {
                val socket = ServerSocket(prefs.controlPort)
                serverSocket = socket
                AppLog.log("net", "controle local na porta ${prefs.controlPort}")
                while (running.get()) {
                    val client = socket.accept()
                    pool.execute { handle(client) }
                }
            } catch (e: Exception) {
                if (running.get()) AppLog.log("net", "servidor caiu: ${e.message}")
            }
        }
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        pool.shutdownNow()
    }

    private fun handle(client: Socket) {
        client.use { socket ->
            socket.soTimeout = 15_000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8))
            val requestLine = reader.readLine() ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0]
            val path = parts[1].substringBefore('?')

            var contentLength = 0
            var token = ""
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                val idx = line.indexOf(':')
                if (idx <= 0) continue
                val name = line.substring(0, idx).trim().lowercase()
                val value = line.substring(idx + 1).trim()
                if (name == "content-length") contentLength = value.toIntOrNull() ?: 0
                if (name == "x-muse-token") token = value
            }
            val body = if (contentLength > 0) {
                val buffer = CharArray(contentLength.coerceAtMost(64_000))
                var read = 0
                while (read < buffer.size) {
                    val n = reader.read(buffer, read, buffer.size - read)
                    if (n < 0) break
                    read += n
                }
                String(buffer, 0, read)
            } else {
                ""
            }

            val response: JSONObject = when {
                token != prefs.controlToken ->
                    JSONObject().put("ok", false).put("message", "token invalido")
                method == "GET" && path == "/status" -> engine.statusJson()
                method == "POST" && path in setOf("/command", "/chat", "/say") -> {
                    val json = try {
                        JSONObject(body)
                    } catch (_: Exception) {
                        JSONObject()
                    }
                    if (path == "/chat" && !json.has("type")) json.put("type", "chat")
                    if (path == "/say" && !json.has("type")) json.put("type", "say")
                    var answer = JSONObject().put("ok", true).put("queued", true)
                    val latch = java.util.concurrent.CountDownLatch(1)
                    engine.handleCommand(json) {
                        answer = it
                        latch.countDown()
                    }
                    // Espera a resposta real (acao/visao demoram segundos).
                    latch.await(25, java.util.concurrent.TimeUnit.SECONDS)
                    answer
                }
                else -> JSONObject().put("ok", false).put("message", "rota desconhecida")
            }
            writeResponse(socket, response)
        }
    }

    private fun writeResponse(socket: Socket, json: JSONObject) {
        val bytes = json.toString().toByteArray(Charsets.UTF_8)
        val header = "HTTP/1.1 200 OK\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Content-Length: ${bytes.size}\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Headers: Content-Type, X-Muse-Token\r\n" +
            "Connection: close\r\n\r\n"
        socket.getOutputStream().use { out ->
            out.write(header.toByteArray(Charsets.UTF_8))
            out.write(bytes)
            out.flush()
        }
    }
}
