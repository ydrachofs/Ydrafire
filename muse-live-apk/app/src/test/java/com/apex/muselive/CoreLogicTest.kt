package com.apex.muselive

import com.apex.muselive.ai.EmotionParser
import com.apex.muselive.ai.SentenceSplitter
import com.apex.muselive.character.Emotion
import com.apex.muselive.chat.ChatKind
import com.apex.muselive.chat.ChatMessage
import com.apex.muselive.chat.ChatQueue
import com.apex.muselive.safety.AgentAction
import com.apex.muselive.safety.SafetyPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CoreLogicTest {

    @Test
    fun `fila prioriza presente sobre conversa`() {
        val queue = ChatQueue()
        assertTrue(queue.offer(ChatMessage("ana", "oi muse", ChatKind.CHAT), 1000))
        assertTrue(queue.offer(ChatMessage("bob", "mandou rosa", ChatKind.GIFT), 1100))
        assertEquals("bob", queue.poll()?.user)
        assertEquals("ana", queue.poll()?.user)
    }

    @Test
    fun `fila barra link duplicada e flood`() {
        val queue = ChatQueue()
        assertFalse(queue.offer(ChatMessage("ana", "entra https://exemplo.com", ChatKind.CHAT), 1000))
        assertTrue(queue.offer(ChatMessage("ana", "oi", ChatKind.CHAT), 1000))
        assertFalse(queue.offer(ChatMessage("ana", "oi", ChatKind.CHAT), 2000))
        assertFalse(queue.offer(ChatMessage("ana", "outra coisa", ChatKind.CHAT), 3000))
    }

    @Test
    fun `seguranca bloqueia automacao no tiktok`() {
        val tap = AgentAction(AgentAction.Type.TAP, x = 100, y = 200)
        assertFalse(SafetyPolicy.check(tap, "com.zhiliaoapp.musically").allowed)
        assertTrue(SafetyPolicy.check(tap, "com.example.app").allowed)
        val shot = AgentAction(AgentAction.Type.SCREENSHOT)
        assertTrue(SafetyPolicy.check(shot, "com.zhiliaoapp.musically").allowed)
    }

    @Test
    fun `seguranca nao digita segredo`() {
        val type = AgentAction(AgentAction.Type.TYPE, text = "minha senha e 1234")
        assertFalse(SafetyPolicy.check(type, "com.example.app").allowed)
    }

    @Test
    fun `parser de emocao remove marcador`() {
        val parsed = EmotionParser.parse("[emotion:excited:0.9] Bora, gente!")
        assertEquals(Emotion.EXCITED, parsed.emotion)
        assertEquals(0.9f, parsed.intensity, 0.001f)
        assertEquals("Bora, gente!", parsed.text)
    }

    @Test
    fun `frases sao quebradas para a voz comecar rapido`() {
        val parts = SentenceSplitter.split("Oi gente, tudo bem com voces? Hoje tem live nova!")
        assertEquals(2, parts.size)
    }
}
