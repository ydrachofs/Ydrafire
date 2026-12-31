import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseToggleAction,
  shouldBlockGameMode,
  shouldBlockGameAutoAi,
  filterMenuForGameMode,
  isGameAdminMenuFile,
  convWelcomeText,
  GAME_EXTRA_COMMANDS,
} from "../System/GameMode.js";
import {
  isSoundSticker,
  antigifuKind,
  shouldDeleteAntigifu,
} from "../System/Antigifu.js";

const base = { isGroup: true, isCmd: true, gameOn: true };

test("/game ligado barra comando de membro comum", () => {
  assert.equal(shouldBlockGameMode({ ...base }), true);
});

test("/game nao barra adm, dono, mod nem o proprio bot", () => {
  assert.equal(shouldBlockGameMode({ ...base, isAdmin: true }), false);
  assert.equal(shouldBlockGameMode({ ...base, isCreator: true }), false);
  assert.equal(shouldBlockGameMode({ ...base, modcheck: true }), false);
  assert.equal(shouldBlockGameMode({ ...base, itsMe: true }), false);
});

test("/game desligado, no privado ou sem comando nao barra", () => {
  assert.equal(shouldBlockGameMode({ ...base, gameOn: false }), false);
  assert.equal(shouldBlockGameMode({ ...base, isGroup: false }), false);
  assert.equal(shouldBlockGameMode({ ...base, isCmd: false }), false);
  assert.equal(shouldBlockGameMode({}), false);
});

test("/game: Muse Game (muse1) atende membro, resto da IA calado", () => {
  // Slot muse1 = Muse Game: responde membro comum.
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: true, slotId: "muse1" }), false);
  // Slot muse2 e chatbot generico (sem slotId): calados pra membro.
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: true, slotId: "muse2" }), true);
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: true }), true);
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: true, slotId: "muse2", isAdmin: true }), false);
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: true, isCreator: true }), false);
  assert.equal(shouldBlockGameAutoAi({ isGroup: false, gameOn: true }), false);
  assert.equal(shouldBlockGameAutoAi({ isGroup: true, gameOn: false }), false);
});

test("/game: /muse1 e /info1 liberados pra membro, resto bloqueado", () => {
  assert.equal(shouldBlockGameMode({ ...base, inputCMD: "muse1" }), false);
  assert.equal(shouldBlockGameMode({ ...base, inputCMD: "info1" }), false);
  assert.equal(shouldBlockGameMode({ ...base, inputCMD: "menu" }), true);
  assert.equal(shouldBlockGameMode({ ...base, inputCMD: "dice" }), true);
  assert.equal(shouldBlockGameMode({ ...base, inputCMD: "muse2" }), true);
});

test("parseToggleAction: on/off/status, sem argumento alterna", () => {
  assert.equal(parseToggleAction("on"), "on");
  assert.equal(parseToggleAction("OFF"), "off");
  assert.equal(parseToggleAction(" status "), "status");
  assert.equal(parseToggleAction(""), "toggle");
  assert.equal(parseToggleAction(undefined), "toggle");
  assert.equal(parseToggleAction("banana"), "invalid");
});

test("menu com /game ligado so mostra administracao", () => {
  const texto = [
    ["group.js", "antilink", "game", "conv", "antgifu", "info1"],
    ["moderator.js", "addmod", "ban"],
    ["fun.js", "dice"],
    ["sticker.js", "sticker"],
    ["muse.js", "muse1"],
  ];
  const filtrado = filterMenuForGameMode(texto, true);
  assert.deepEqual(filtrado.map(([f]) => f), ["group.js", "moderator.js"]);
  // Extras do modo continuam visiveis (vivem em group.js).
  const cmds = filtrado.flatMap(([, ...c]) => c);
  for (const extra of GAME_EXTRA_COMMANDS) assert.ok(cmds.includes(extra));
  // Desligado: menu completo.
  assert.equal(filterMenuForGameMode(texto, false).length, texto.length);
  // Formato interativo { file, commands } tambem filtra.
  const interativo = texto.map(([file, ...commands]) => ({ file: file.replace(".js", ""), commands }));
  assert.deepEqual(
    filterMenuForGameMode(interativo, true).map((c) => c.file),
    ["group", "moderator"],
  );
  assert.equal(isGameAdminMenuFile("group"), true);
  assert.equal(isGameAdminMenuFile("moderator.js"), true);
  assert.equal(isGameAdminMenuFile("fun"), false);
});

test("/conv: boas-vindas com nome do grupo e mencao", () => {
  const txt = convWelcomeText({ groupName: "RAULSZ", participant: "5511999999999@s.whatsapp.net" });
  assert.match(txt, /Bem-vindo\(a\) ao grupo \*RAULSZ\*, @5511999999999!/);
  assert.match(txt, /regras do grupo/);
  // Sem nome do grupo cai no RAULSZ; LID tambem menciona.
  assert.match(convWelcomeText({ participant: "123456@lid" }), /\*RAULSZ\*, @123456!/);
  assert.match(convWelcomeText({ groupName: "Tests", participant: "123:4@s.whatsapp.net" }), /\*Tests\*, @123!/);
});

test("/antgifu: so figurinha com som/animada cai", () => {
  // Figurinha animada/com som: apaga.
  assert.equal(isSoundSticker("stickerMessage", "image/webp", { isAnimated: true }), true);
  assert.equal(isSoundSticker("stickerMessage", "video/mp4", {}), true);
  assert.equal(antigifuKind("stickerMessage", "image/webp", { isAnimated: true }), "figurinha-com-som");
  // Figurinha normal sem som: NAO apaga.
  assert.equal(isSoundSticker("stickerMessage", "image/webp", {}), false);
  assert.equal(isSoundSticker("stickerMessage", "image/webp", { isAnimated: false }), false);
  // Audio/nota de voz normal: NAO apaga.
  assert.equal(isSoundSticker("audioMessage", "audio/ogg", {}), false);
  assert.equal(antigifuKind("audioMessage", "audio/ogg", {}), "");
  // Video/imagem/texto: nao.
  assert.equal(antigifuKind("videoMessage", "video/mp4", {}), "");
  assert.equal(antigifuKind("conversation", "", {}), "");
});

test("/antgifu gate: apaga adm/mod/dono extra; so Ikaro/bot isentos", () => {
  const g = { isGroup: true, antigifuOn: true, isBotAdmin: true, kind: "figurinha-com-som" };
  assert.equal(shouldDeleteAntigifu(g), true); // membro comum
  assert.equal(shouldDeleteAntigifu({ ...g, isAdmin: true }), true);
  assert.equal(shouldDeleteAntigifu({ ...g, isCreator: true }), true); // dono extra
  assert.equal(shouldDeleteAntigifu({ ...g, modcheck: true }), true);
  assert.equal(shouldDeleteAntigifu({ ...g, isPrimaryOwner: true }), false); // Ikaro
  assert.equal(shouldDeleteAntigifu({ ...g, itsMe: true }), false); // proprio bot
  assert.equal(shouldDeleteAntigifu({ ...g, isBotAdmin: false }), false);
  assert.equal(shouldDeleteAntigifu({ ...g, antigifuOn: false }), false);
  assert.equal(shouldDeleteAntigifu({ ...g, isGroup: false }), false);
  assert.equal(shouldDeleteAntigifu({ ...g, kind: "" }), false);
});

test("persistencia por grupo: gameMode, conv e antigifu", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-game-"));
  process.env.LOCAL_DB_PATH = path.join(dir, "apex-db.json");
  try {
    const db = await import("../System/Database_Core.js");
    const g1 = "120363000000000011@g.us";
    const g2 = "120363000000000012@g.us";
    assert.equal(await db.checkGameMode(g1), false);
    assert.equal(await db.checkConv(g1), false);
    assert.equal(await db.checkAntigifu(g1), false);
    await db.setGameMode(g1);
    await db.setConv(g1);
    await db.setAntigifu(g1);
    assert.equal(await db.checkGameMode(g1), true);
    assert.equal(await db.checkConv(g1), true);
    assert.equal(await db.checkAntigifu(g1), true);
    assert.equal(await db.checkGameMode(g2), false); // outro grupo intacto
    const saved = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, "utf8"));
    const row = saved.groups.find((g) => g.id === g1);
    assert.equal(row.gameMode, true);
    assert.equal(row.conv, true);
    assert.equal(row.antigifu, true);
    await db.delGameMode(g1);
    await db.delConv(g1);
    await db.delAntigifu(g1);
    assert.equal(await db.checkGameMode(g1), false);
    assert.equal(await db.checkConv(g1), false);
    assert.equal(await db.checkAntigifu(g1), false);
  } finally {
    delete process.env.LOCAL_DB_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
