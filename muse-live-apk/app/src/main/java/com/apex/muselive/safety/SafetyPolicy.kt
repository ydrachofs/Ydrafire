package com.apex.muselive.safety

/**
 * Regras duras da ponte. Valem para IA, painel e relay: nenhuma origem
 * consegue contornar. Em especial: NENHUMA automacao dentro do TikTok
 * (curtir, seguir, comentar, abrir live sozinho etc.) — a conta ja tem
 * pendencia de seguranca e automacao de engajamento gera banimento.
 */
object SafetyPolicy {

    private val TIKTOK_PACKAGES = setOf(
        "com.zhiliaoapp.musically",      // TikTok global
        "com.ss.android.ugc.trill",      // TikTok regional
        "com.ss.android.ugc.aweme",      // Douyin
        "com.zhiliaoapp.musically.go"    // TikTok Lite
    )

    /** Apps onde tocar/digitar e proibido (banco, senhas, sistema). */
    private val BLOCKED_PACKAGES = TIKTOK_PACKAGES + setOf(
        "com.android.systemui",
        "com.android.settings"
    )

    private val SENSITIVE_WORDS = listOf(
        "senha", "password", "pix", "transferir", "transferencia",
        "cartao", "cvv", "token", "codigo de verificacao", "otp"
    )

    data class Decision(val allowed: Boolean, val reason: String)

    fun check(action: AgentAction, foregroundPackage: String?): Decision {
        val pkg = foregroundPackage.orEmpty()

        // Leitura de tela e sempre permitida (nao interage).
        if (action.type == AgentAction.Type.SCREENSHOT ||
            action.type == AgentAction.Type.READ_SCREEN ||
            action.type == AgentAction.Type.NONE
        ) {
            return Decision(true, "leitura")
        }

        if (pkg in TIKTOK_PACKAGES) {
            return Decision(
                false,
                "automacao dentro do TikTok e proibida (risco de ban); " +
                    "a live e aberta manualmente pelo dono"
            )
        }
        if (pkg in BLOCKED_PACKAGES) {
            return Decision(false, "app protegido: $pkg")
        }

        if (action.type == AgentAction.Type.TYPE) {
            val lower = action.text.lowercase()
            if (SENSITIVE_WORDS.any { lower.contains(it) }) {
                return Decision(false, "texto sensivel nao e digitado pela ponte")
            }
        }
        if (action.type == AgentAction.Type.OPEN_APP) {
            if (action.text in TIKTOK_PACKAGES) {
                return Decision(false, "abrir o TikTok e manual, nao automatizado")
            }
            if (!action.text.matches(Regex("[a-zA-Z0-9_.]+"))) {
                return Decision(false, "pacote invalido")
            }
        }
        return Decision(true, "ok")
    }

    fun isTikTok(pkg: String?): Boolean = pkg in TIKTOK_PACKAGES
}
