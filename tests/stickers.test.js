import { test } from "node:test";
import assert from "node:assert/strict";
import { slugTag, findSticker, extractStickerMarker, stickerCatalogPrompt } from "../System/Stickers.js";

const figs = [
  { id: "a", tags: ["risada", "zoeira"], desc: "gato rindo" },
  { id: "b", tags: ["ciume"], desc: "menina de bico" },
];

test("slug e busca por tag", () => {
  assert.equal(slugTag("Ciúme Fofo!"), "ciume-fofo");
  assert.equal(findSticker(figs, "zoeira").id, "a");
  assert.equal(findSticker(figs, "nada"), null);
});

test("marcador sai do texto e vira figurinha", () => {
  const r = extractStickerMarker("kkkkk para [fig:risada]", figs);
  assert.equal(r.text, "kkkkk para");
  assert.equal(r.sticker.id, "a");
  const sem = extractStickerMarker("oi tudo bem", figs);
  assert.equal(sem.sticker, null);
  const inventada = extractStickerMarker("oi [fig:inexistente]", figs);
  assert.equal(inventada.text, "oi");
  assert.equal(inventada.sticker, null);
});

test("catalogo pro prompt lista tags sem arquivo", () => {
  const c = stickerCatalogPrompt(figs);
  assert.ok(c.includes("[fig:risada]"));
  assert.ok(!c.includes(".webp"));
  assert.equal(stickerCatalogPrompt([]), "");
});
