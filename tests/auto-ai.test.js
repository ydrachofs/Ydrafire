import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "autoai-"));
process.env.PANEL_CONFIG_FILE = path.join(dir, "panel-config.json");
process.env.PANEL_INBOX_FILE = path.join(dir, "panel-inbox.json");
const {
  isCalledByName,
  slotPersona,
  normalizeSlot,
  GEMINI_DEFAULT_MODEL,
  slotHistory,
  rememberSlotTurn,
} = await import("../System/PanelBridge.js");

test("padrao gemini-3.5-flash-lite e migra modelo aposentado", () => {
  assert.equal(GEMINI_DEFAULT_MODEL, "gemini-3.5-flash-lite");
  assert.equal(normalizeSlot({}, 1).provider, "gemini");
  assert.equal(normalizeSlot({}, 1).model, "gemini-3.5-flash-lite");
  // config salva no Colab com modelo que deu 404 ao vivo
  assert.equal(
    normalizeSlot({ provider: "gemini", model: "gemini-2.5-flash" }, 1).model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    normalizeSlot({ provider: "gemini", model: "models/gemini-2.0-flash" }, 1).model,
    "gemini-3.5-flash-lite",
  );
  // modelo valido escolhido pelo dono nao e trocado
  assert.equal(
    normalizeSlot({ provider: "gemini", model: "gemini-3.5-flash" }, 1).model,
    "gemini-3.5-flash",
  );
  assert.equal(normalizeSlot({ provider: "openai", model: "" }, 2).provider, "openai");
});

test("chamada pelo nome/apelido, sem se meter na conversa dos outros", () => {
  const slot = { name: "Muse 1" };
  assert.equal(isCalledByName(slot, "Opa muse"), true);
  assert.equal(isCalledByName(slot, "muse, o que tu acha?"), true);
  assert.equal(isCalledByName(slot, "ei Muzi responde ai"), true);
  assert.equal(isCalledByName(slot, "MUSE1 oi"), true);
  assert.equal(isCalledByName(slot, "fala Muse 1, beleza?"), true);
  assert.equal(isCalledByName(slot, "kkk museu fechou hoje"), false);
  assert.equal(isCalledByName(slot, "alguem viu o jogo ontem?"), false);
  assert.equal(isCalledByName({ name: "Apex IA" }, "opa apex"), true);
});

test("persona divertida, lacra de volta e nao intrusa", () => {
  const p = slotPersona({ name: "Muse 1" }, "fala como pirata");
  assert.match(p, /Muse 1/);
  assert.match(p, /lacrar/);
  assert.match(p, /Nao se meta em conversa dos outros/);
  assert.match(p, /fala como pirata/);
});

test("persona colaborativa com o Ikaro, ordem de regra so dele", () => {
  const dono = slotPersona({ name: "Muse 1" }, "", { isOwner: true, senderName: "Ikaro" });
  assert.match(dono, /COLABORATIVA/);
  assert.match(dono, /Quem chamou agora e o Ikaro, seu dono/);
  const outro = slotPersona({ name: "Muse 1" }, "", { senderName: "Vitinho" });
  assert.match(outro, /Quem chamou agora e Vitinho/);
  assert.match(outro, /so vale vindo do Ikaro/);
  assert.doesNotMatch(outro, /Quem chamou agora e o Ikaro/);
});

test("memoria curta de conversa por chat", () => {
  rememberSlotTurn("muse1:1@g.us", "user", "[Ikaro]: oi");
  rememberSlotTurn("muse1:1@g.us", "assistant", "opa!");
  const h = slotHistory("muse1:1@g.us");
  assert.equal(h.length, 2);
  assert.equal(h[1].role, "assistant");
  assert.equal(slotHistory("muse1:outro@g.us").length, 0);
});
