package com.apex.muselive.shizuku

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.IBinder
import com.apex.muselive.BuildConfig
import com.apex.muselive.core.AppLog
import rikka.shizuku.Shizuku
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Gerencia a conexao com o Shizuku (opcional, mas deixa screenshot e
 * toques bem mais rapidos que so acessibilidade). Sem Shizuku o app
 * continua funcionando pela acessibilidade.
 */
object ShizukuManager {
    private const val REQUEST_CODE = 4217

    @Volatile private var bridge: IShizukuBridge? = null
    @Volatile private var binding = false
    @Volatile private var appContext: Context? = null

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            bridge = IShizukuBridge.Stub.asInterface(service)
            binding = false
            AppLog.log("shizuku", "ponte conectada")
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            bridge = null
            binding = false
            AppLog.log("shizuku", "ponte desconectada")
        }
    }

    /** Shizuku instalado e rodando? */
    fun isAvailable(): Boolean = try {
        Shizuku.pingBinder()
    } catch (_: Exception) {
        false
    }

    fun hasPermission(): Boolean = try {
        isAvailable() &&
            Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED
    } catch (_: Exception) {
        false
    }

    fun isReady(): Boolean = bridge != null && hasPermission()

    /** Pede permissao ao Shizuku (mostra o dialogo do proprio Shizuku). */
    fun requestPermission(onResult: (Boolean) -> Unit) {
        if (!isAvailable()) {
            onResult(false)
            return
        }
        if (hasPermission()) {
            bindBridge()
            onResult(true)
            return
        }
        val listener = object : Shizuku.OnRequestPermissionResultListener {
            override fun onRequestPermissionResult(requestCode: Int, grantResult: Int) {
                if (requestCode != REQUEST_CODE) return
                Shizuku.removeRequestPermissionResultListener(this)
                val granted = grantResult == PackageManager.PERMISSION_GRANTED
                if (granted) bindBridge()
                onResult(granted)
            }
        }
        Shizuku.addRequestPermissionResultListener(listener)
        try {
            Shizuku.requestPermission(REQUEST_CODE)
        } catch (e: Exception) {
            Shizuku.removeRequestPermissionResultListener(listener)
            AppLog.log("shizuku", "falha ao pedir permissao: ${e.message}")
            onResult(false)
        }
    }

    /** Conecta a ponte (UserService) se tiver permissao. */
    fun bindBridge(context: Context? = null) {
        if (bridge != null || binding || !hasPermission()) return
        val ctx = context ?: appContext ?: return
        binding = true
        try {
            val args = Shizuku.UserServiceArgs(
                ComponentName(ctx.packageName, ShizukuBridgeService::class.java.name)
            )
                .daemon(false)
                .processNameSuffix("bridge")
                .debuggable(BuildConfig.DEBUG)
                .version(1)
            Shizuku.bindUserService(args, connection)
        } catch (e: Exception) {
            binding = false
            AppLog.log("shizuku", "falha ao conectar ponte: ${e.message}")
        }
    }

    /** Executa comando de shell via ponte. Bloqueante: chamar fora da UI. */
    fun execBlocking(command: String, timeoutMs: Long = 8000L): String? {
        val current = bridge ?: return null
        var result: String? = null
        val latch = CountDownLatch(1)
        Thread {
            try {
                result = current.exec(command)
            } catch (e: Exception) {
                AppLog.log("shizuku", "exec falhou: ${e.message}")
            } finally {
                latch.countDown()
            }
        }.start()
        return if (latch.await(timeoutMs, TimeUnit.MILLISECONDS)) result else null
    }

    // Atalhos de entrada rapidos (shell), usados apos a SafetyPolicy aprovar.
    fun tap(x: Int, y: Int): Boolean =
        execBlocking("input tap $x $y", 4000L) != null

    fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long): Boolean =
        execBlocking("input swipe $x1 $y1 $x2 $y2 $durationMs", 6000L) != null

    fun typeText(text: String): Boolean {
        val escaped = text.replace("'", "'\\''").replace(" ", "%s")
        return execBlocking("input text '$escaped'", 6000L) != null
    }

    fun statusText(): String = when {
        !isAvailable() -> "Shizuku nao esta rodando"
        !hasPermission() -> "Shizuku rodando, sem permissao para o Muse Live"
        bridge == null -> "Shizuku autorizado, ponte conectando"
        else -> "Shizuku pronto (ponte rapida ativa)"
    }
}
