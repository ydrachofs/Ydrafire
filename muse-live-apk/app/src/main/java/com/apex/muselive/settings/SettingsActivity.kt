package com.apex.muselive.settings

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import com.apex.muselive.accessibility.MuseAccessibilityService
import com.apex.muselive.ai.AiBrain
import com.apex.muselive.ai.AiRequest
import com.apex.muselive.character.Emotion
import com.apex.muselive.core.AppLog
import com.apex.muselive.core.MuseApp
import com.apex.muselive.core.Prefs
import com.apex.muselive.live.LiveService
import com.apex.muselive.shizuku.ShizukuManager
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.concurrent.Executors

/**
 * Ajustes completos (tela do dono, nao aparece na live):
 * provedor de IA + chave, voz, ponte Shizuku/Acessibilidade,
 * painel/relay e testes. Feito em codigo para o APK nao depender
 * de biblioteca de UI.
 */
class SettingsActivity : Activity() {

    private lateinit var prefs: Prefs
    private val executor = Executors.newSingleThreadExecutor()

    private lateinit var providerType: EditText
    private lateinit var providerBase: EditText
    private lateinit var providerModel: EditText
    private lateinit var providerKey: EditText
    private lateinit var fallbackModel: EditText
    private lateinit var fallbackKey: EditText
    private lateinit var relayUrl: EditText
    private lateinit var deviceName: EditText
    private lateinit var idleEnabled: CheckBox
    private lateinit var visionEnabled: CheckBox
    private lateinit var statusText: TextView

    private var pitch = 1.15f
    private var rate = 1.05f
    private var volume = 1.0f
    private var semitones = 0f
    private var pauseMs = 180L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = MuseApp.of(this).prefs
        ShizukuManager.init(this)
        pitch = prefs.voicePitch
        rate = prefs.voiceRate
        volume = prefs.voiceVolume
        semitones = prefs.voiceSemitones
        pauseMs = prefs.sentencePauseMs
        setContentView(buildUi())
        refreshStatus()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    private fun buildUi(): ScrollView {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(32))
            setBackgroundColor(Color.rgb(18, 8, 31))
        }
        root.addView(title("Muse Live — Ajustes"))
        statusText = body("")
        root.addView(statusText)

        root.addView(section("Provedor de IA"))
        root.addView(body("Tipo: gemini ou openai (Groq/OpenRouter/Cerebras...). A chave fica criptografada no aparelho."))
        providerType = field(prefs.providerType, "gemini ou openai")
        providerBase = field(prefs.providerBaseUrl, "Base URL (so para openai)")
        providerModel = field(prefs.providerModel, "Modelo, ex.: gemini-2.0-flash")
        providerKey = field(prefs.providerApiKey, "Chave de API", password = true)
        root.addView(providerType); root.addView(providerBase)
        root.addView(providerModel); root.addView(providerKey)
        root.addView(body("Fallback opcional (compativel com OpenAI) se o principal limitar:"))
        fallbackModel = field(prefs.fallbackModel, "Modelo fallback, ex.: llama-3.3-70b-versatile")
        fallbackKey = field(prefs.fallbackApiKey, "Chave fallback", password = true)
        root.addView(fallbackModel); root.addView(fallbackKey)
        root.addView(button("Salvar provedor") { saveAll(); toast("Provedor salvo") })
        root.addView(button("Testar IA agora") { saveAll(); testAi() })

        root.addView(section("Voz da Muse"))
        root.addView(slider("Grave/agudo (pitch)", pitch, 0.5f, 2.0f) { pitch = it })
        root.addView(slider("Tonalidade fina (semitons)", semitones, -6f, 6f) { semitones = it })
        root.addView(slider("Velocidade", rate, 0.5f, 2.0f) { rate = it })
        root.addView(slider("Volume", volume, 0f, 1f) { volume = it })
        root.addView(slider("Pausa entre frases (ms)", pauseMs.toFloat(), 0f, 1500f) {
            pauseMs = it.toLong()
        })
        root.addView(button("Salvar voz e testar") {
            saveAll()
            LiveService.instance?.engine()
                ?.say("Oi! Eu sou a Muse, ao vivo. Assim esta minha voz agora!", Emotion.HAPPY)
                ?: toast("Abra a tela da personagem primeiro")
        })

        root.addView(section("Ponte de tela (visao e toques)"))
        root.addView(body(
            "Acessibilidade le a tela e toca fora do TikTok. Shizuku deixa mais rapido, sem root. " +
                "Automacao dentro do TikTok e bloqueada no codigo para proteger a conta."
        ))
        visionEnabled = check("Visao computacional ligada", prefs.visionEnabled)
        root.addView(visionEnabled)
        root.addView(button("Abrir ajustes de Acessibilidade") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        })
        root.addView(button("Conectar Shizuku") {
            ShizukuManager.requestPermission { granted ->
                runOnUiThread {
                    toast(if (granted) "Shizuku autorizado" else "Shizuku nao autorizado/rodando")
                    refreshStatus()
                }
            }
        })
        root.addView(button("Salvar ponte") { saveAll(); refreshStatus() })

        root.addView(section("Painel de controle"))
        root.addView(body(
            "Controle local (mesma Wi-Fi): http://${localIp()}:${prefs.controlPort} " +
                "com o cabecalho X-Muse-Token. Relay: URL do backend do painel Base44 (opcional)."
        ))
        relayUrl = field(prefs.relayUrl, "URL do relay, ex.: https://seu-relay.exemplo")
        deviceName = field(prefs.deviceName, "Nome deste aparelho")
        root.addView(relayUrl); root.addView(deviceName)
        idleEnabled = check("Frases de espera quando o chat esta quieto", prefs.idlePhrasesEnabled)
        root.addView(idleEnabled)
        root.addView(button("Salvar painel") { saveAll(); toast("Painel salvo; reinicie o app para aplicar relay") })
        root.addView(button("Copiar token de controle") {
            val clipboard = getSystemService(ClipboardManager::class.java)
            clipboard.setPrimaryClip(ClipData.newPlainText("Muse Live token", prefs.controlToken))
            toast("Token copiado (nao compartilhe)")
        })

        root.addView(section("Live"))
        root.addView(button("Iniciar motor da live") {
            startService(Intent(this, LiveService::class.java))
            toast("Motor iniciado")
            refreshStatus()
        })
        root.addView(button("Parar motor da live") {
            stopService(Intent(this, LiveService::class.java))
            toast("Motor parado")
            refreshStatus()
        })
        root.addView(button("Voltar para a personagem") { finish() })

        root.addView(section("Registro recente"))
        root.addView(body(AppLog.tail(2500).ifBlank { "(sem registros ainda)" }))

        return ScrollView(this).apply { addView(root) }
    }

    private fun saveAll() {
        prefs.providerType = providerType.text.toString().trim().lowercase()
            .ifBlank { "gemini" }
        prefs.providerBaseUrl = providerBase.text.toString()
        prefs.providerModel = providerModel.text.toString()
        prefs.providerApiKey = providerKey.text.toString()
        prefs.fallbackModel = fallbackModel.text.toString()
        prefs.fallbackApiKey = fallbackKey.text.toString()
        prefs.relayUrl = relayUrl.text.toString()
        prefs.deviceName = deviceName.text.toString()
        prefs.idlePhrasesEnabled = idleEnabled.isChecked
        prefs.visionEnabled = visionEnabled.isChecked
        prefs.voicePitch = pitch
        prefs.voiceRate = rate
        prefs.voiceVolume = volume
        prefs.voiceSemitones = semitones
        prefs.sentencePauseMs = pauseMs
    }

    private fun testAi() {
        toast("Testando IA...")
        executor.execute {
            try {
                val reply = AiBrain(prefs).reply(
                    AiRequest(
                        systemPrompt = "Responda com [emotion:happy:0.8] e uma frase curta.",
                        userPrompt = "Diga oi para o Ikaro e confirme que voce esta pronta para a live."
                    )
                )
                runOnUiThread {
                    toast("${reply.providerName} em ${reply.latencyMs}ms")
                    LiveService.instance?.engine()?.say(reply.text, reply.emotion)
                }
            } catch (e: Exception) {
                runOnUiThread { toast("IA falhou: ${e.message}") }
            }
        }
    }

    private fun refreshStatus() {
        if (!::statusText.isInitialized) return
        statusText.text = buildString {
            append("Acessibilidade: ")
            append(if (MuseAccessibilityService.isRunning) "ligada" else "desligada")
            append("\nShizuku: ").append(ShizukuManager.statusText())
            append("\nMotor da live: ")
            append(if (LiveService.instance != null) "rodando" else "parado")
            append("\nProvedor: ").append(prefs.providerType)
            append(" / ").append(prefs.providerModel)
            append("\nControle local: http://").append(localIp())
            append(":").append(prefs.controlPort)
        }
    }

    private fun localIp(): String {
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val addresses = interfaces.nextElement().inetAddresses
                while (addresses.hasMoreElements()) {
                    val address = addresses.nextElement()
                    if (!address.isLoopbackAddress && address is Inet4Address) {
                        return address.hostAddress ?: "127.0.0.1"
                    }
                }
            }
        } catch (_: Exception) {
        }
        return "127.0.0.1"
    }

    // ---- Helpers de UI ----
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun title(text: String) = TextView(this).apply {
        this.text = text
        textSize = 24f
        setTextColor(Color.WHITE)
        setPadding(0, 0, 0, dp(8))
    }

    private fun section(text: String) = TextView(this).apply {
        this.text = text
        textSize = 18f
        setTextColor(Color.rgb(196, 154, 255))
        setPadding(0, dp(20), 0, dp(6))
    }

    private fun body(text: String) = TextView(this).apply {
        this.text = text
        textSize = 14f
        setTextColor(Color.rgb(220, 210, 235))
        setPadding(0, dp(4), 0, dp(8))
    }

    private fun field(value: String, hint: String, password: Boolean = false) =
        EditText(this).apply {
            setText(value)
            this.hint = hint
            setTextColor(Color.WHITE)
            setHintTextColor(Color.rgb(150, 140, 170))
            if (password) {
                inputType = InputType.TYPE_CLASS_TEXT or
                    InputType.TYPE_TEXT_VARIATION_PASSWORD
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(8) }
        }

    private fun check(label: String, checked: Boolean) = CheckBox(this).apply {
        text = label
        isChecked = checked
        setTextColor(Color.WHITE)
    }

    private fun button(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(8) }
    }

    private fun slider(
        label: String,
        initial: Float,
        min: Float,
        max: Float,
        onChange: (Float) -> Unit
    ): LinearLayout {
        val container = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val labelView = body("$label: ${formatValue(initial)}")
        val seek = SeekBar(this).apply {
            this.max = 1000
            progress = (((initial - min) / (max - min)) * 1000).toInt().coerceIn(0, 1000)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar?, progress: Int, fromUser: Boolean) {
                    val value = min + (max - min) * progress / 1000f
                    labelView.text = "$label: ${formatValue(value)}"
                    onChange(value)
                }
                override fun onStartTrackingTouch(bar: SeekBar?) = Unit
                override fun onStopTrackingTouch(bar: SeekBar?) = Unit
            })
        }
        container.addView(labelView)
        container.addView(seek)
        return container
    }

    private fun formatValue(value: Float): String =
        if (value >= 100f) value.toInt().toString() else "%.2f".format(value)

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
