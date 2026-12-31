import { test } from "node:test";
import assert from "node:assert/strict";
import { extractAudioMarker, voiceForPersona, PERSONA_VOICES, clonedVoiceEnabled, voiceCacheKey } from "../System/Voice.js";

test("marcador [audio] sai do texto", () => {
  const r = extractAudioMarker("oi meu bem [audio]");
  assert.equal(r.text, "oi meu bem");
  assert.equal(r.wantsAudio, true);
  assert.equal(extractAudioMarker("oi").wantsAudio, false);
});

test("cada persona tem voz propria", () => {
  const voices = Object.values(PERSONA_VOICES).map((v) => v.gemini);
  assert.equal(new Set(voices).size, voices.length);
  assert.equal(voiceForPersona({ id: "anime-obcecada" }).gemini, "Leda");
  assert.ok(voiceForPersona(null).gemini);
});

test("voz clonada so Yuna e so com XTTS_URL", () => {
  const yuna = { id: "anime-obcecada" };
  assert.equal(clonedVoiceEnabled(yuna, {}), false);
  assert.equal(clonedVoiceEnabled(yuna, { XTTS_URL: "http://127.0.0.1:8020" }), true);
  assert.equal(clonedVoiceEnabled({ id: "pessoa-comum" }, { XTTS_URL: "http://x" }), false);
  assert.equal(clonedVoiceEnabled(null, { XTTS_URL: "http://x" }), false);
  assert.equal(voiceCacheKey(" Oi "), voiceCacheKey("oi"));
  assert.notEqual(voiceCacheKey("oi"), voiceCacheKey("tchau"));
});
