import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "emo-"));
process.env.EMOTIONS_FILE = path.join(dir, "emotions.json");
process.env.PANEL_CONFIG_FILE = path.join(dir, "panel-config.json");
process.env.PANEL_INBOX_FILE = path.join(dir, "panel-inbox.json");
const { PERSONAS, resolvePersonaChoice, personaById, formatPersonaList } =
  await import("../System/Personas.js");
const {
  EMOTIONS, baseState, decayEmotions, adjustEmotions, deriveMood,
  emotionPrompt, formatEmotions, applyMessageEmotions, currentEmotions,
  resetEmotions,
} = await import("../System/Emotions.js");
const { slotPersona, normalizeSlot } = await import("../System/PanelBridge.js");

test("3 personas adultas com base 0-10", () => {
  assert.equal(PERSONAS.length, 3);
  for (const p of PERSONAS) {
    assert.match(p.prompt, /ADULTA|adulta/);
    for (const e of EMOTIONS) assert.ok(p.base[e] >= 0 && p.base[e] <= 10, `${p.id}.${e}`);
  }
  assert.ok(PERSONAS[0].base.amor >= 8 && PERSONAS[0].base.ciumes >= 7);
  assert.ok(PERSONAS[2].base.vergonha <= 2 && PERSONAS[2].base.empolgacao >= 7);
});

test("escolha de persona por numero, nome, slug e off", () => {
  assert.equal(resolvePersonaChoice("1").persona.id, "anime-obcecada");
  assert.equal(resolvePersonaChoice("2").persona.id, "pessoa-comum");
  assert.equal(resolvePersonaChoice("3").persona.id, "flertante");
  assert.equal(resolvePersonaChoice("pessoa comum").persona.id, "pessoa-comum");
  assert.equal(resolvePersonaChoice("anime-obcecada").persona.id, "anime-obcecada");
  assert.equal(resolvePersonaChoice("off").persona, null);
  assert.equal(resolvePersonaChoice("padrão").persona, null);
  assert.equal(resolvePersonaChoice("9"), null);
  assert.equal(resolvePersonaChoice("xyz"), null);
  const lista = formatPersonaList("flertante", "/", "muse1");
  assert.match(lista, /1\./);
  assert.match(lista, /per 1/);
  assert.match(lista, /\(atual\)/);
});

test("personaId invalido na config volta pro padrao", () => {
  assert.equal(normalizeSlot({ personaId: "flertante" }, 1).personaId, "flertante");
  assert.equal(normalizeSlot({ personaId: "inventada" }, 1).personaId, "");
  assert.equal(normalizeSlot({}, 1).personaId, "");
});

test("clamp 0-10 e teto de +-2 por mensagem", () => {
  const p = PERSONAS[0];
  const cheio = Object.fromEntries(EMOTIONS.map((e) => [e, 10]));
  const { state } = adjustEmotions(cheio, { text: "linda perfeita te amo ❤️ kkk", isOwner: true, persona: p });
  for (const e of EMOTIONS) assert.ok(state[e] <= 10 && state[e] >= 0);
  const vazio = Object.fromEntries(EMOTIONS.map((e) => [e, 0]));
  const r2 = adjustEmotions(vazio, { text: "idiota burra chata odeio voce", persona: p }).state;
  assert.ok(r2.raiva <= 2, `raiva ${r2.raiva} passou do teto`);
  assert.ok(r2.felicidade >= 0);
});

test("elogio sobe felicidade/amor, ofensa sobe raiva", () => {
  const p = PERSONAS[1];
  const base = baseState(p);
  const elogiada = adjustEmotions(base, { text: "voce e linda e inteligente", persona: p }).state;
  assert.ok(elogiada.felicidade > base.felicidade);
  assert.ok(elogiada.amor > base.amor);
  const ofendida = adjustEmotions(base, { text: "cala a boca, idiota", persona: p }).state;
  assert.ok(ofendida.raiva > base.raiva);
  assert.ok(ofendida.felicidade < base.felicidade);
});

test("ciumes da persona 1 quando nao-dono fala; dono acalma", () => {
  const p = PERSONAS[0];
  const base = baseState(p);
  const outro = adjustEmotions(base, { text: "opa muse", isOwner: false, persona: p }).state;
  assert.ok(outro.ciumes > base.ciumes);
  const dono = adjustEmotions(base, { text: "opa muse", isOwner: true, persona: p }).state;
  assert.ok(dono.ciumes < base.ciumes);
  assert.ok(dono.amor >= base.amor);
  // persona comum nao dispara ciumes so por outra pessoa falar
  const comum = adjustEmotions(baseState(PERSONAS[1]), { text: "opa muse", persona: PERSONAS[1] }).state;
  assert.equal(comum.ciumes, PERSONAS[1].base.ciumes);
});

test("anti-spam: mesmo gatilho repetido tem efeito decrescente", () => {
  const p = PERSONAS[1];
  const base = baseState(p);
  const uma = adjustEmotions(base, { text: "linda", persona: p }).state;
  const repetida = adjustEmotions(base, { text: "linda", persona: p, repeats: { elogio: 3 } }).state;
  assert.ok(repetida.felicidade - base.felicidade < uma.felicidade - base.felicidade);
});

test("decaimento por meia-vida rumo a base; tedio sobe no silencio", () => {
  const p = PERSONAS[1];
  const quente = { ...baseState(p), raiva: 10, amor: 10, tedio: 1 };
  const depois10min = decayEmotions(quente, p, 10 * 60_000);
  // raiva meia-vida 10min: metade do caminho pra base (2) => ~6
  assert.ok(Math.abs(depois10min.raiva - 6) < 0.6, `raiva ${depois10min.raiva}`);
  // amor meia-vida 6h: quase nao mexe em 10min
  assert.ok(depois10min.amor > 9.5);
  const depoisHoras = decayEmotions(quente, p, 6 * 60 * 60_000);
  assert.ok(depoisHoras.tedio > 7, `tedio ${depoisHoras.tedio}`);
  assert.ok(depoisHoras.raiva < 2.5);
});

test("humor derivado das combinacoes", () => {
  assert.equal(deriveMood({ amor: 9, ciumes: 8 }), "possessiva");
  assert.equal(deriveMood({ raiva: 8, felicidade: 2 }), "irritada");
  assert.equal(deriveMood({ felicidade: 8, empolgacao: 9 }), "animada");
  assert.equal(deriveMood({ tristeza: 8 }), "pra baixo");
  assert.equal(deriveMood({ vergonha: 8 }), "tímida");
  assert.equal(deriveMood({}), "tranquila");
});

test("prompt de emocao: comportamento, sem mandar falar numeros", () => {
  const prompt = emotionPrompt({ amor: 9, ciumes: 9 });
  assert.match(prompt, /possessiva/);
  assert.match(prompt, /Nunca fale numeros/);
  assert.match(prompt, /sem culpa, sem cobranca/);
  assert.doesNotMatch(prompt, /\b\d+\s*\/\s*10\b/);
  assert.doesNotMatch(prompt, /raiva:|amor:|ciumes:/);
});

test("slotPersona injeta persona e humor, regras acima da persona", () => {
  const p = slotPersona({ name: "Muse 1", personaId: "anime-obcecada" }, "", {
    senderName: "Vitinho",
    emotions: { amor: 9, ciumes: 9 },
  });
  assert.match(p, /obcecada/);
  assert.match(p, /regras acima vencem/);
  assert.match(p, /so vale vindo do Ikaro/);
  assert.match(p, /Nao se meta em conversa dos outros/);
  const padrao = slotPersona({ name: "Muse 1" }, "");
  assert.doesNotMatch(padrao, /Persona atual/);
  assert.doesNotMatch(padrao, /Humor atual/);
});

test("persistencia por slot+chat, reset e formato pro dono", async () => {
  const p = PERSONAS[0];
  const s1 = await applyMessageEmotions("muse1", "111@g.us", {
    text: "opa muse", isOwner: false, persona: p, sender: "outro",
  });
  assert.ok(s1.ciumes > p.base.ciumes);
  const outroChat = await currentEmotions("muse1", "222@g.us", p);
  assert.equal(outroChat.ciumes, p.base.ciumes);
  const reset = await resetEmotions("muse1", "111@g.us", p);
  assert.equal(reset.ciumes, p.base.ciumes);
  assert.match(formatEmotions(reset), /Ciúmes/);
  assert.ok(personaById("flertante"));
});
