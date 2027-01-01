package com.apex.muselive.live

import android.content.Context
import android.content.Intent
import com.apex.muselive.accessibility.MuseAccessibilityService
import com.apex.muselive.core.AppLog
import com.apex.muselive.safety.AgentAction
import com.apex.muselive.safety.SafetyPolicy
import com.apex.muselive.shizuku.ShizukuManager

/**
 * Executa acoes de tela pedidas pela IA/painel, sempre depois da
 * SafetyPolicy. Prefere Shizuku (rapido) e cai para Acessibilidade.
 * Bloqueante em alguns caminhos: chamar fora da thread principal.
 */
class ActionExecutor(private val context: Context) {

    @Volatile private var lastActionMs: Long = 0L

    data class Result(val ok: Boolean, val message: String)

    fun execute(action: AgentAction): Result {
        val service = MuseAccessibilityService.instance
        val foreground = service?.foregroundPackage
        val decision = SafetyPolicy.check(action, foreground)
        AppLog.log(
            "action",
            "${action.type} app=$foreground permitido=${decision.allowed} (${decision.reason})"
        )
        if (!decision.allowed) return Result(false, decision.reason)

        // Limite de ritmo: nada de rajada de toques.
        val now = System.currentTimeMillis()
        if (action.type != AgentAction.Type.SCREENSHOT &&
            action.type != AgentAction.Type.READ_SCREEN &&
            now - lastActionMs < MIN_INTERVAL_MS
        ) {
            return Result(false, "aguarde: limite de ritmo das acoes")
        }
        lastActionMs = now

        val ok = when (action.type) {
            AgentAction.Type.TAP -> tap(action.x, action.y)
            AgentAction.Type.SWIPE ->
                swipe(action.x, action.y, action.x2, action.y2, action.durationMs)
            AgentAction.Type.TYPE -> type(action.text)
            AgentAction.Type.BACK -> service?.pressBack() == true ||
                ShizukuManager.execBlocking("input keyevent 4", 4000L) != null
            AgentAction.Type.HOME -> service?.pressHome() == true ||
                ShizukuManager.execBlocking("input keyevent 3", 4000L) != null
            AgentAction.Type.OPEN_APP -> openApp(action.text)
            AgentAction.Type.SCREENSHOT, AgentAction.Type.READ_SCREEN ->
                true // tratados pelo pipeline de visao
            AgentAction.Type.NONE -> false
        }
        return Result(ok, if (ok) "executado" else "falhou (ponte indisponivel?)")
    }

    private fun tap(x: Int, y: Int): Boolean {
        if (ShizukuManager.isReady()) return ShizukuManager.tap(x, y)
        return MuseAccessibilityService.instance?.tap(x, y) == true
    }

    private fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long): Boolean {
        if (ShizukuManager.isReady()) return ShizukuManager.swipe(x1, y1, x2, y2, durationMs)
        return MuseAccessibilityService.instance?.swipe(x1, y1, x2, y2, durationMs) == true
    }

    private fun type(text: String): Boolean {
        // Acessibilidade digita acento direito; shell e o plano B.
        if (MuseAccessibilityService.instance?.typeText(text) == true) return true
        if (ShizukuManager.isReady()) return ShizukuManager.typeText(text)
        return false
    }

    private fun openApp(packageName: String): Boolean {
        val intent = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: return false
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return true
    }

    companion object {
        private const val MIN_INTERVAL_MS = 450L
    }
}
