import { test } from "node:test";
import assert from "node:assert/strict";
import { extractAudioMarker, voiceForPersona, PERSONA_VOICES } from "../System/Voice.js";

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
