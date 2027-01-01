package com.apex.muselive.chat

import java.util.PriorityQueue

enum class ChatKind(val priority: Int) {
    GIFT(0), FOLLOW(1), QUESTION(2), CHAT(3), LIKE_BATCH(4)
}

data class ChatMessage(
    val user: String,
    val text: String,
    val kind: ChatKind = ChatKind.CHAT,
    val receivedAtMs: Long = System.currentTimeMillis()
) {
    companion object {
        fun classify(user: String, text: String, kindName: String?): ChatMessage {
            val kind = try {
                ChatKind.valueOf((kindName ?: "").uppercase())
            } catch (_: Exception) {
                if (text.contains('?')) ChatKind.QUESTION else ChatKind.CHAT
            }
            return ChatMessage(user.take(40), text.take(300), kind)
        }
    }
}

/**
 * Fila do chat da live: presente > seguidor novo > pergunta > conversa.
 * Anti-spam: duplicada recente, link, flood do mesmo usuario e teto de fila.
 * Classe pura (sem Android) para ser testavel na JVM.
 */
class ChatQueue(
    private val maxSize: Int = 60,
    private val dedupeWindowMs: Long = 30_000L,
    private val userCooldownMs: Long = 8_000L
) {
    private val queue = PriorityQueue<ChatMessage>(
        compareBy<ChatMessage> { it.kind.priority }.thenBy { it.receivedAtMs }
    )
    private val recentKeys = ArrayDeque<Pair<String, Long>>()
    private val lastByUser = HashMap<String, Long>()

    @Synchronized
    fun offer(message: ChatMessage, nowMs: Long = System.currentTimeMillis()): Boolean {
        val text = message.text.trim()
        if (text.isEmpty()) return false
        if (containsLink(text) && message.kind != ChatKind.GIFT) return false
        if (isShouting(text)) return false

        val key = message.user.lowercase() + "|" + text.lowercase()
        prune(nowMs)
        if (recentKeys.any { it.first == key }) return false

        val last = lastByUser[message.user.lowercase()]
        if (message.kind == ChatKind.CHAT && last != null && nowMs - last < userCooldownMs) return false

        if (queue.size >= maxSize) {
            // Fila cheia: so entra se for mais importante que o ultimo da fila.
            val worst = queue.maxWithOrNull(
                compareBy<ChatMessage> { it.kind.priority }.thenBy { it.receivedAtMs }
            ) ?: return false
            if (message.kind.priority >= worst.kind.priority) return false
            queue.remove(worst)
        }
        queue.add(message.copy(text = text, receivedAtMs = nowMs))
        recentKeys.addLast(key to nowMs)
        lastByUser[message.user.lowercase()] = nowMs
        return true
    }

    @Synchronized
    fun poll(): ChatMessage? = queue.poll()

    @Synchronized
    fun size(): Int = queue.size

    @Synchronized
    fun clear() {
        queue.clear()
        recentKeys.clear()
        lastByUser.clear()
    }

    private fun prune(nowMs: Long) {
        while (recentKeys.isNotEmpty() && nowMs - recentKeys.first().second > dedupeWindowMs) {
            recentKeys.removeFirst()
        }
    }

    private fun containsLink(text: String): Boolean {
        val lower = text.lowercase()
        return lower.contains("http://") || lower.contains("https://") ||
            lower.contains("www.") || lower.contains(".com/") || lower.contains("wa.me/")
    }

    private fun isShouting(text: String): Boolean {
        val letters = text.filter { it.isLetter() }
        if (letters.length < 12) return false
        val upper = letters.count { it.isUpperCase() }
        return upper.toFloat() / letters.length > 0.85f
    }
}
