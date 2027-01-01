package com.apex.muselive.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.apex.muselive.core.AppLog
import java.util.concurrent.Executors

/** Elemento visivel da tela, ja resumido para a IA nao receber lixo. */
data class ScreenNode(
    val text: String,
    val description: String,
    val className: String,
    val bounds: Rect,
    val clickable: Boolean,
    val editable: Boolean
)

data class ScreenSnapshot(
    val packageName: String,
    val nodes: List<ScreenNode>,
    val capturedAtMs: Long
) {
    /** Texto compacto para o prompt da IA (rapido e barato em tokens). */
    fun toPromptText(maxNodes: Int = 60): String {
        val sb = StringBuilder()
        sb.append("App em foco: ").append(packageName).append('\n')
        nodes.filter { it.text.isNotBlank() || it.description.isNotBlank() }
            .take(maxNodes)
            .forEach { n ->
                val label = n.text.ifBlank { n.description }
                sb.append("- \"").append(label.take(80)).append("\"")
                sb.append(" centro=(").append(n.bounds.centerX()).append(',')
                    .append(n.bounds.centerY()).append(')')
                if (n.clickable) sb.append(" [clicavel]")
                if (n.editable) sb.append(" [editavel]")
                sb.append('\n')
            }
        return sb.toString()
    }
}

/**
 * Ponte de tela via Acessibilidade (sem root):
 * - le a arvore de elementos (rapido, sem screenshot);
 * - screenshot nativo do Android 11+;
 * - gestos de toque/arrastar e digitacao.
 * Quem decide o que pode executar e a SafetyPolicy, nao este servico.
 */
class MuseAccessibilityService : AccessibilityService() {

    @Volatile var foregroundPackage: String = ""
        private set

    private val screenshotExecutor = Executors.newSingleThreadExecutor()

    override fun onServiceConnected() {
        instance = this
        AppLog.log("a11y", "servico de acessibilidade conectado")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            event.packageName?.toString()?.let { foregroundPackage = it }
        }
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) instance = null
        screenshotExecutor.shutdownNow()
        super.onDestroy()
    }

    /** Snapshot da arvore de elementos da janela ativa. */
    fun snapshot(maxNodes: Int = 140): ScreenSnapshot {
        val root = rootInActiveWindow
        val nodes = mutableListOf<ScreenNode>()
        if (root != null) {
            collect(root, nodes, maxNodes, depth = 0)
        }
        return ScreenSnapshot(
            packageName = root?.packageName?.toString() ?: foregroundPackage,
            nodes = nodes,
            capturedAtMs = System.currentTimeMillis()
        )
    }

    private fun collect(
        node: AccessibilityNodeInfo,
        out: MutableList<ScreenNode>,
        maxNodes: Int,
        depth: Int
    ) {
        if (out.size >= maxNodes || depth > 24) return
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        if (bounds.width() > 0 && bounds.height() > 0) {
            out.add(
                ScreenNode(
                    text = node.text?.toString().orEmpty(),
                    description = node.contentDescription?.toString().orEmpty(),
                    className = node.className?.toString().orEmpty(),
                    bounds = bounds,
                    clickable = node.isClickable,
                    editable = node.isEditable
                )
            )
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collect(child, out, maxNodes, depth + 1)
        }
    }

    /** Screenshot rapido (Android 11+). Callback na thread do executor. */
    fun takeScreenshotBitmap(onResult: (Bitmap?) -> Unit) {
        takeScreenshot(
            Display.DEFAULT_DISPLAY,
            screenshotExecutor,
            object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    val bitmap = try {
                        Bitmap.wrapHardwareBuffer(result.hardwareBuffer, result.colorSpace)
                            ?.copy(Bitmap.Config.ARGB_8888, false)
                    } catch (_: Exception) {
                        null
                    } finally {
                        result.hardwareBuffer.close()
                    }
                    onResult(bitmap)
                }

                override fun onFailure(errorCode: Int) {
                    AppLog.log("a11y", "screenshot falhou: codigo $errorCode")
                    onResult(null)
                }
            }
        )
    }

    fun tap(x: Int, y: Int): Boolean = gesture(x, y, x, y, 90L)

    fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long): Boolean =
        gesture(x1, y1, x2, y2, durationMs.coerceIn(80L, 2000L))

    private fun gesture(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long): Boolean {
        val path = Path().apply {
            moveTo(x1.toFloat(), y1.toFloat())
            lineTo(x2.toFloat(), y2.toFloat())
        }
        val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    /** Digita no campo focado/editavel da tela atual. */
    fun typeText(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = findEditable(root) ?: return false
        val args = Bundle().apply {
            putCharSequence(
                AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text
            )
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun findEditable(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isEditable && node.isVisibleToUser) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            findEditable(child)?.let { return it }
        }
        return null
    }

    fun pressBack(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)
    fun pressHome(): Boolean = performGlobalAction(GLOBAL_ACTION_HOME)

    companion object {
        @Volatile var instance: MuseAccessibilityService? = null
            private set

        val isRunning: Boolean get() = instance != null
    }
}
