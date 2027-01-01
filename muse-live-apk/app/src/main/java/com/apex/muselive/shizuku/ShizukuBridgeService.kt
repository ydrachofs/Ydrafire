package com.apex.muselive.shizuku

import android.content.Context
import androidx.annotation.Keep
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
import kotlin.system.exitProcess

/**
 * Processo executado pelo Shizuku com privilegio de shell (uid 2000),
 * sem root. So expoe execucao de comando com limite de tempo e saida.
 * Quem chama continua passando pela SafetyPolicy do app.
 */
@Keep
class ShizukuBridgeService : IShizukuBridge.Stub {

    @Keep
    constructor() : super()

    @Keep
    constructor(@Suppress("UNUSED_PARAMETER") context: Context) : super()

    override fun exec(command: String): String {
        if (command.length > 4000) return "ERRO: comando longo demais"
        return try {
            val process = Runtime.getRuntime().exec(arrayOf("sh", "-c", command))
            val output = StringBuilder()
            val readerThread = Thread {
                BufferedReader(InputStreamReader(process.inputStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (output.length < MAX_OUTPUT) output.append(line).append('\n')
                    }
                }
            }
            val errorThread = Thread {
                BufferedReader(InputStreamReader(process.errorStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (output.length < MAX_OUTPUT) output.append(line).append('\n')
                    }
                }
            }
            readerThread.start()
            errorThread.start()
            val finished = process.waitFor(20, TimeUnit.SECONDS)
            if (!finished) {
                process.destroyForcibly()
                return "ERRO: timeout"
            }
            readerThread.join(1000)
            errorThread.join(1000)
            output.toString()
        } catch (e: Exception) {
            "ERRO: ${e.message}"
        }
    }

    override fun destroy() {
        exitProcess(0)
    }

    companion object {
        private const val MAX_OUTPUT = 2_000_000
    }
}
