import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseAntipornAction,
  antipornMediaKind,
  shouldAnalyzeAntiporn,
  videoThumbnailBuffer,
  antipornHash,
  antipornCacheGet,
  antipornCacheSet,
  pickVisionSlot,
  classifyExplicitImage,
  isExplicitVerdict,
  ANTIPORN_MAX_IMAGE_BYTES,
  shouldAnalyzeAntipornText,
  antipornTextHash,
  heavyProfanityMatch,
  classifyHateText,
  isHateVerdict,
  ANTIPORN_MIN_CONFIDENCE,
  ANTIPORN_TEXT_MIN_CONFIDENCE,
} from "../System/Antiporn.js";

const base = { isGroup: true, antipornOn: true, isBotAdmin: true, kind: "image", fileLength: 1000 };

test("/antiporn analisa midia de membro comum com bot admin", () => {
  assert.equal(shouldAnalyzeAntiporn({ ...base }), true);
  assert.equal(shouldAnalyzeAntiporn({ ...base, kind: "sticker" }), true);
  assert.equal(shouldAnalyzeAntiporn({ ...base, kind: "video", fileLength: 999_999_999 }), true); // video so miniatura
});

test("/antiporn: so Ikaro e o bot isentos; adm/mod/dono extra analisa", () => {
  // Pedido do Ikaro 2026-12-31: pega adm, mod e dono extra.
  assert.equal(shouldAnalyzeAntiporn({ ...base, isAdmin: true }), true);
  assert.equal(shouldAnalyzeAntiporn({ ...base, isCreator: true }), true); // dono extra
  assert.equal(shouldAnalyzeAntiporn({ ...base, modcheck: true }), true);
  assert.equal(shouldAnalyzeAntiporn({ ...base, isPrimaryOwner: true }), false); // Ikaro
  assert.equal(shouldAnalyzeAntiporn({ ...base, itsMe: true }), false); // proprio bot
  assert.equal(shouldAnalyzeAntiporn({ ...base, antipornOn: false }), false);
  assert.equal(shouldAnalyzeAntiporn({ ...base, isGroup: false }), false);
  assert.equal(shouldAnalyzeAntiporn({ ...base, isBotAdmin: false }), false);
  assert.equal(shouldAnalyzeAntiporn({ ...base, kind: "" }), false);
  assert.equal(shouldAnalyzeAntiporn({}), false);
});

test("/antiporn nao baixa midia gigante", () => {
  assert.equal(shouldAnalyzeAntiporn({ ...base, fileLength: ANTIPORN_MAX_IMAGE_BYTES + 1 }), false);
  assert.equal(shouldAnalyzeAntiporn({ ...base, kind: "sticker", fileLength: 3 * 1024 * 1024 }), false);
});

test("antipornMediaKind e parseAntipornAction", () => {
  assert.equal(antipornMediaKind("imageMessage", "image/jpeg"), "image");
  assert.equal(antipornMediaKind("stickerMessage", "image/webp"), "sticker");
  assert.equal(antipornMediaKind("videoMessage", "video/mp4"), "video");
  assert.equal(antipornMediaKind("conversation", ""), "");
  assert.equal(antipornMediaKind("audioMessage", "audio/ogg"), "");
  assert.equal(parseAntipornAction("on"), "on");
  assert.equal(parseAntipornAction("OFF"), "off");
  assert.equal(parseAntipornAction(" status "), "status");
  assert.equal(parseAntipornAction(""), "toggle");
  assert.equal(parseAntipornAction("banana"), "invalid");
});

test("miniatura de video: so jpeg valido e pequeno", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  assert.deepEqual(videoThumbnailBuffer({ jpegThumbnail: jpeg }), jpeg);
  assert.deepEqual(videoThumbnailBuffer({ jpegThumbnail: jpeg.toString("base64") }), jpeg);
  assert.equal(videoThumbnailBuffer({ jpegThumbnail: Buffer.from("nao-jpeg") }), null);
  assert.equal(videoThumbnailBuffer({}), null);
  assert.equal(videoThumbnailBuffer(null), null);
});

test("cache por hash guarda so o veredito", () => {
  const h = antipornHash(Buffer.from("foto-teste"));
  assert.equal(antipornCacheGet(h), null);
  antipornCacheSet(h, true);
  assert.equal(antipornCacheGet(h), true);
  assert.notEqual(antipornHash(Buffer.from("outra")), h);
});

test("pickVisionSlot: muse1 com chave, senao muse2, senao null", () => {
  assert.equal(pickVisionSlot({ slots: { muse1: { apiKey: "a" }, muse2: { apiKey: "b" } } }).apiKey, "a");
  assert.equal(pickVisionSlot({ slots: { muse1: {}, muse2: { apiKey: "b" } } }).apiKey, "b");
  assert.equal(pickVisionSlot({ slots: { muse1: {}, muse2: {} } }), null);
  assert.equal(pickVisionSlot(null), null);
});

const mockFetch = (payload, ok = true) => async () => ({
  ok,
  json: async () => payload,
});
const geminiReply = (text) => ({ candidates: [{ content: { parts: [{ text }] } }] });
const slot = { provider: "gemini", apiKey: "chave-teste", model: "gemini-3.5-flash-lite" };
const img = Buffer.from([0xff, 0xd8, 0xff, 1]);

test("classifyExplicitImage: explicito com confianca alta apaga", async () => {
  const v = await classifyExplicitImage(slot, img, "image/jpeg", {
    fetchImpl: mockFetch(geminiReply('{"explicit":true,"confidence":0.97}')),
  });
  assert.deepEqual(v, { explicit: true, confidence: 0.97 });
  assert.equal(isExplicitVerdict(v), true);
});

test("classifyExplicitImage: praia/duvida nao apaga (conservador)", async () => {
  const praia = await classifyExplicitImage(slot, img, "image/jpeg", {
    fetchImpl: mockFetch(geminiReply('{"explicit":false,"confidence":0.99}')),
  });
  assert.equal(isExplicitVerdict(praia), false);
  const duvida = await classifyExplicitImage(slot, img, "image/jpeg", {
    fetchImpl: mockFetch(geminiReply('{"explicit":true,"confidence":0.5}')),
  });
  assert.equal(isExplicitVerdict(duvida), false); // confianca baixa = nao apaga
});

test("classifyExplicitImage: sem chave/erro/lixo = null (nao apaga)", async () => {
  assert.equal(await classifyExplicitImage({ provider: "gemini" }, img), null);
  assert.equal(await classifyExplicitImage(null, img), null);
  assert.equal(await classifyExplicitImage(slot, img, "image/jpeg", { fetchImpl: mockFetch({}, false) }), null);
  assert.equal(await classifyExplicitImage(slot, img, "image/jpeg", { fetchImpl: mockFetch(geminiReply("sei la")) }), null);
  assert.equal(await classifyExplicitImage(slot, img, "image/jpeg", {
    fetchImpl: async () => { throw new Error("rede"); },
  }), null);
  assert.equal(isExplicitVerdict(null), false);
});

test("persistencia por grupo no banco local (data/apex-db.json)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-antiporn-"));
  process.env.LOCAL_DB_PATH = path.join(dir, "apex-db.json");
  try {
    const db = await import("../System/Database_Core.js");
    const g1 = "120363000000000011@g.us";
    const g2 = "120363000000000012@g.us";
    assert.equal(await db.checkAntiporn(g1), false);
    await db.setAntiporn(g1);
    assert.equal(await db.checkAntiporn(g1), true);
    assert.equal(await db.checkAntiporn(g2), false);
    const saved = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, "utf8"));
    assert.equal(saved.groups.find((g) => g.id === g1)?.antiporn, true);
    await db.delAntiporn(g1);
    assert.equal(await db.checkAntiporn(g1), false);
  } finally {
    delete process.env.LOCAL_DB_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const textBase = { isGroup: true, antipornOn: true, isBotAdmin: true, text: "mensagem qualquer do grupo" };

test("/antiporn texto: so Ikaro/bot isentos; adm/mod/dono extra analisa", () => {
  assert.equal(shouldAnalyzeAntipornText({ ...textBase }), true);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, isAdmin: true }), true);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, isCreator: true }), true); // dono extra
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, modcheck: true }), true);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, isPrimaryOwner: true }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, itsMe: true }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, isCmd: true }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, isBotAdmin: false }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, antipornOn: false }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, text: "oi" }), false);
  assert.equal(shouldAnalyzeAntipornText({ ...textBase, text: "x".repeat(2001) }), false);
});

test("classifyHateText: odio com confianca alta apaga, brincadeira nao", async () => {
  const odio = await classifyHateText(slot, "texto de teste", {
    fetchImpl: mockFetch(geminiReply('{"hate":true,"confidence":0.95}')),
  });
  assert.equal(isHateVerdict(odio), true);
  const brincadeira = await classifyHateText(slot, "kkk seu bobo", {
    fetchImpl: mockFetch(geminiReply('{"hate":false,"confidence":0.9}')),
  });
  assert.equal(isHateVerdict(brincadeira), false);
  const duvida = await classifyHateText(slot, "texto ambiguo", {
    fetchImpl: mockFetch(geminiReply('{"hate":true,"confidence":0.6}')),
  });
  assert.equal(isHateVerdict(duvida), false);
});

test("classifyHateText: sem chave/erro = null; hash normaliza caixa", async () => {
  assert.equal(await classifyHateText({ provider: "gemini" }, "texto qualquer"), null);
  assert.equal(await classifyHateText(slot, "texto qualquer", { fetchImpl: mockFetch({}, false) }), null);
  assert.equal(antipornTextHash("  Oi Grupo "), antipornTextHash("oi grupo"));
  assert.notEqual(antipornTextHash("oi grupo"), antipornHash(Buffer.from("oi grupo")));
});

// Reforco 2026-12-31: relato ao vivo "Vai tomar no cu" nao apagou.
test("pre-filtro: xingamento pesado apaga mesmo sem alvo nomeado", () => {
  for (const t of [
    "Vai tomar no cu",
    "vai tomar no cuuu",
    "V4I TOMAR NO CU",
    "filho da puta",
    "filho da p*ta",
    "seu merda",
    "sua vagabunda",
    "vai se foder",
    "puta que pariu",
    "seu arrombado",
    "v a i t o m a r n o c u",
  ]) assert.equal(heavyProfanityMatch(t), true, t);
});

test("pre-filtro: palavrão leve/interjeicao e palavra comum ficam", () => {
  for (const t of [
    "caralho, que susto",
    "porra, perdi de novo",
    "caramba mano kkk",
    "seu bobo kkkk",
    "que merda de dia", // frustracao, sem ofensa a pessoa
    "a disputa foi boa, o computador quebrou",
    "escuta aqui, cuidado no caminho",
    "vou no curso amanha",
    "bom dia grupo, bora treinar",
    "",
  ]) assert.equal(heavyProfanityMatch(t), false, t);
});

test("limiares reforcados: midia 0.75, texto 0.70", () => {
  assert.equal(ANTIPORN_MIN_CONFIDENCE, 0.75);
  assert.equal(ANTIPORN_TEXT_MIN_CONFIDENCE, 0.7);
  assert.equal(isExplicitVerdict({ explicit: true, confidence: 0.75 }), true);
  assert.equal(isExplicitVerdict({ explicit: true, confidence: 0.74 }), false);
  assert.equal(isHateVerdict({ hate: true, confidence: 0.7 }), true);
  assert.equal(isHateVerdict({ hate: true, confidence: 0.69 }), false);
  assert.equal(isHateVerdict({ hate: false, confidence: 0.99 }), false);
});
