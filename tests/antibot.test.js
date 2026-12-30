import test from "node:test";
import assert from "node:assert/strict";
import { classifyBotMessage } from "../System/Antibot.js";

// ID tipico do app oficial (longo) x IDs de biblioteca de bot (curtos).
const HUMAN_ID = "A1B2C3D4E5F60718293A4B5C6D7E8F90";
const MENU_TEXT = [
  "🤖 MENU DO BOT",
  "!menu - menu",
  "!ping - teste",
  "!sticker - figurinha",
  "!play - musica",
  "!kick - remover",
  "!antilink on",
].join("\n");

test("assinatura de ID de bot apaga (BAE5/3EB0)", () => {
  assert.equal(
    classifyBotMessage({ id: "BAE5A1B2C3D4E5F6", type: "conversation", text: "oi" }).isBot,
    true,
  );
  assert.equal(
    classifyBotMessage({ id: "3EB0A1B2C3D4E5F60718", type: "audioMessage", text: "" }).isBot,
    true,
  );
});

test("mensagem interativa (botoes/lista) apaga", () => {
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "buttonsMessage", text: "" }).isBot,
    true,
  );
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "listMessage", text: "" }).isBot,
    true,
  );
});

test("humano digitando comando de outro bot NAO apaga", () => {
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "conversation", text: "!menu" }).isBot,
    false,
  );
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "conversation", text: ".antibot on" }).isBot,
    false,
  );
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "conversation", text: "/menu" }).isBot,
    false,
  );
});

test("humano encaminhando menu de bot NAO apaga (texto sozinho nunca apaga)", () => {
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "extendedTextMessage", text: MENU_TEXT }).isBot,
    false,
  );
});

test("menu/prefixo estrangeiro com ID curto apaga (combinacao)", () => {
  assert.equal(
    classifyBotMessage({ id: "A1B2C3D4E5F60718", type: "extendedTextMessage", text: MENU_TEXT }).isBot,
    true,
  );
  assert.equal(
    classifyBotMessage({ id: "A1B2C3D4E5F60718", type: "conversation", text: "!menu" }).isBot,
    true,
  );
});

test("conversa normal e ID curto sozinho nao apagam", () => {
  assert.equal(
    classifyBotMessage({ id: HUMAN_ID, type: "conversation", text: "kkk mano olha isso" }).isBot,
    false,
  );
  assert.equal(
    classifyBotMessage({ id: "A1B2C3D4E5F60718", type: "conversation", text: "oi gente" }).isBot,
    false,
  );
  assert.equal(classifyBotMessage({}).isBot, false);
});

import { resetAntibotHistory } from "../System/Antibot.js";

test("interativa escondida em wrapper e botMetadata apagam", () => {
  assert.equal(classifyBotMessage({ id: HUMAN_ID, type: "ephemeralMessage", message: { ephemeralMessage: { message: { buttonsMessage: {} } } } }).isBot, true);
  assert.equal(classifyBotMessage({ id: HUMAN_ID, type: "conversation", text: "oi", message: { extendedTextMessage: { contextInfo: { botMetadata: { personaId: "x" } } } } }).isBot, true);
});

test("id 18hex sozinho nao apaga, com prefixo estrangeiro apaga", () => {
  resetAntibotHistory();
  assert.equal(classifyBotMessage({ id: "A1B2C3D4E5F6071829", type: "conversation", text: "oi gente" }).isBot, false);
  assert.equal(classifyBotMessage({ id: "A1B2C3D4E5F6071829", type: "conversation", text: "!menu" }).isBot, true);
});

test("assinatura de menu com id humano nao apaga; com id curto apaga", () => {
  const txt = "╭─ MENU\n│ !ping\n│ !sticker\nPrefixo: !";
  assert.equal(classifyBotMessage({ id: HUMAN_ID, type: "extendedTextMessage", text: txt }).isBot, false);
  assert.equal(classifyBotMessage({ id: "A1B2C3D4E5F60718", type: "extendedTextMessage", text: txt }).isBot, true);
});

test("comportamento: rajada de comandos estrangeiros com id curto", () => {
  resetAntibotHistory();
  const base = { id: "A1B2C3D4E5F60718", type: "conversation", senderKey: "g|s" };
  classifyBotMessage({ ...base, text: "oi", now: 1000 });
  const v = classifyBotMessage({ ...base, text: "!ping", now: 2000 });
  assert.equal(v.isBot, true); // id curto + prefixo ja apaga
});

test("resposta interativa nunca apaga", () => {
  assert.equal(classifyBotMessage({ id: "BAE5A1B2C3D4E5F6", type: "buttonsResponseMessage", text: "!menu" }).isBot, false);
});
