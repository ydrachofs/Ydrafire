import test from "node:test";
import assert from "node:assert/strict";
import { buildAnimeUrl, generateAnime } from "../System/Anime.js";

test("url codifica prompt com estilo anime e safe", () => {
  const url = buildAnimeUrl("garota de cabelo rosa", 42);
  assert.ok(url.startsWith("https://image.pollinations.ai/prompt/"));
  assert.ok(decodeURIComponent(url).includes("garota de cabelo rosa, anime style"));
  assert.ok(url.includes("safe=true") && url.includes("seed=42"));
});

test("gera buffer de imagem e rejeita nao-imagem", async () => {
  const img = Buffer.alloc(2048, 0xff);
  const okFetch = async () =>
    new Response(img, { headers: { "content-type": "image/jpeg" } });
  assert.equal((await generateAnime("cat", okFetch)).length, 2048);
  const badFetch = async () =>
    new Response("erro", { headers: { "content-type": "text/plain" } });
  await assert.rejects(generateAnime("cat", badFetch), /nao devolveu imagem/);
});
