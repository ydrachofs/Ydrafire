// Voz da persona: ela OUVE audio (transcreve com a IA do slot) e
// RESPONDE em audio com a voz propria de cada persona. Yuna pode usar a
// VOZ CLONADA (servico XTTS local, tools/xtts-server.py) quando XTTS_URL
// estiver no .env; sem isso/erro/timeout, fallback silencioso pra voz de
// antes (Gemini TTS; depois Google TTS pt-BR). Bia/Valentina: Gemini.
import { fetchMediaBuffer } from "./MediaDl.js";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "./Ffmpeg.js";

// Nota de voz do WhatsApp so abre em OGG/Opus: converte WAV/MP3 do TTS.
async function toOpus(buffer, ext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-voice-"));
  const inp = path.join(dir, `in.${ext}`), out = path.join(dir, "out.ogg");
  try {
    fs.writeFileSync(inp, buffer);
    await new Promise((resolve, reject) => {
      execFile(ffmpegPath(), ["-y", "-i", inp, "-c:a", "libopus", "-b:a", "32k", "-ar", "48000", "-ac", "1", out],
        { timeout: 30_000 }, (e) => (e ? reject(e) : resolve()));
    });
    const ogg = fs.readFileSync(out);
    return ogg.length ? { buffer: ogg, mimetype: "audio/ogg; codecs=opus" } : null;
  } catch (e) {
    console.error("[ A.P.E.X ] Voz: conversao opus falhou:", e.message);
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const PERSONA_VOICES = {
  "anime-obcecada": { gemini: "Leda", desc: "jovem, fofa e animada" },
  "pessoa-comum": { gemini: "Kore", desc: "natural, de boa" },
  flertante: { gemini: "Aoede", desc: "suave e confiante" },
  "muse-game": { gemini: "Puck", desc: "animada, de jogadora" },
};
export const voiceForPersona = (persona) =>
  PERSONA_VOICES[persona?.id] || { gemini: "Kore", desc: "natural" };

// Marcador [audio] no fim da resposta = responder em nota de voz.
export function extractAudioMarker(answer) {
  const text = String(answer || "");
  const wants = /\[audio\]/i.test(text);
  return { text: text.replace(/\[audio\]/gi, "").replace(/\s{2,}/g, " ").trim(), wantsAudio: wants };
}

export const audioPromptHint = (persona) =>
  `\nAUDIO: voce consegue mandar nota de voz com sua voz (${voiceForPersona(persona).desc}). Quando a pessoa te mandar audio, ou quando uma nota de voz cair melhor que texto (carinho, zoeira, ciume, saudade), termine sua resposta com [audio] e o bot manda sua fala em audio. No maximo 1 em cada 3 respostas, texto curto quando for audio. Nunca explique o marcador. NUNCA anuncie audio no texto ('toma meu audio', 'vou te mandar um audio', 'mandei um audio'): o marcador [audio] sozinho ja envia a nota de voz com a sua fala; sem marcador, nao fale de enviar audio.`;

// Ouve: transcreve o audio recebido com a IA do slot (Gemini/OpenAI).
export async function transcribeAudio(slot, buffer, mimetype = "audio/ogg") {
  if (!slot?.apiKey || !buffer?.length) return "";
  const provider = String(slot.provider || "gemini").toLowerCase();
  const b64 = buffer.toString("base64");
  try {
    if (provider === "gemini") {
      const model = slot.model || "gemini-3.5-flash-lite";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(60_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [
              { text: "Transcreva este audio de WhatsApp em portugues, so o texto falado, sem comentarios:" },
              { inlineData: { mimeType: mimetype.split(";")[0] || "audio/ogg", data: b64 } },
            ] }],
            generationConfig: { temperature: 0, maxOutputTokens: 500 },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return "";
      return data?.candidates?.[0]?.content?.parts?.map((x) => x.text).join("").trim() || "";
    }
    if (provider === "openai" || slot.baseUrl) {
      const base = (slot.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const form = new FormData();
      form.append("file", new Blob([buffer], { type: mimetype }), "audio.ogg");
      form.append("model", "whisper-1");
      const res = await fetch(`${base}/audio/transcriptions`, {
        method: "POST",
        signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${slot.apiKey}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      return res.ok ? String(data.text || "").trim() : "";
    }
  } catch {}
  return "";
}

function pcmToWav(pcm, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// Voz clonada so da Yuna (a amostra e dela); outras personas nao usam.
export const clonedVoiceEnabled = (persona, env = process.env) =>
  persona?.id === "anime-obcecada" && Boolean(String(env.XTTS_URL || "").trim());

export const voiceCacheKey = (text) =>
  crypto.createHash("sha256").update(String(text).trim().toLowerCase()).digest("hex");

// Tenta o servico XTTS local; qualquer falha retorna null (fallback).
async function speakCloned(text) {
  const base = String(process.env.XTTS_URL || "").trim().replace(/\/$/, "");
  if (!base) return null;
  const cacheDir = path.join(process.cwd(), "data", "voice-cache");
  const cacheFile = path.join(cacheDir, `${voiceCacheKey(text)}.ogg`);
  try {
    const hit = fs.readFileSync(cacheFile);
    if (hit.length) return { buffer: hit, mimetype: "audio/ogg; codecs=opus" };
  } catch {}
  try {
    const timeout = Number(process.env.XTTS_TIMEOUT_MS) || 45_000;
    const res = await fetch(`${base}/tts`, {
      method: "POST",
      signal: AbortSignal.timeout(timeout),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, persona: "yuna" }),
    });
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length || buffer.length > 8 * 1024 * 1024) return null;
    const type = String(res.headers.get("content-type") || "");
    const voice = /ogg|opus/i.test(type)
      ? { buffer, mimetype: "audio/ogg; codecs=opus" }
      : await toOpus(buffer, /wav/i.test(type) ? "wav" : "mp3");
    if (voice?.buffer?.length) {
      try {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(`${cacheFile}.tmp`, voice.buffer);
        fs.renameSync(`${cacheFile}.tmp`, cacheFile);
      } catch {}
    }
    return voice;
  } catch (e) {
    console.error("[ A.P.E.X ] Voz: XTTS falhou, fallback:", e.message);
    return null;
  }
}

// Fala: gera a nota de voz da persona. Retorna { buffer, mimetype }.
export async function speakPersona(slot, persona, text) {
  const clean = String(text || "").replace(/[*_`~]/g, "").slice(0, 600).trim();
  if (!clean) return null;
  if (clonedVoiceEnabled(persona)) {
    const cloned = await speakCloned(clean).catch(() => null);
    if (cloned?.buffer) return cloned;
  }
  const provider = String(slot?.provider || "gemini").toLowerCase();
  if (provider === "gemini" && slot?.apiKey) {
    try {
      const voice = voiceForPersona(persona).gemini;
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(60_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `Fale em portugues brasileiro, ${voiceForPersona(persona).desc}, como uma garota no WhatsApp: ${clean}` }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
            },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      if (res.ok && inline?.data) {
        const rate = Number(String(inline.mimeType || "").match(/rate=(\d+)/)?.[1]) || 24000;
        return toOpus(pcmToWav(Buffer.from(inline.data, "base64"), rate), "wav");
      }
    } catch (e) { console.error("[ A.P.E.X ] Voz: TTS Gemini falhou:", e.message); }
  }
  // Fallback sem chave Gemini: Google TTS pt-BR (voz padrao).
  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=pt-BR&q=${encodeURIComponent(clean.slice(0, 200))}`;
    const buffer = await fetchMediaBuffer(url);
    if (buffer?.length) return toOpus(buffer, "mp3");
  } catch {}
  return null;
}
