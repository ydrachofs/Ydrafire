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

test("503 tenta de novo com seed nova e consegue", async () => {
  const img = Buffer.alloc(2048, 0xff);
  const urls = [];
  let calls = 0;
  const flaky = async (url) => {
    urls.push(url);
    calls++;
    if (calls < 3) return new Response("busy", { status: 503 });
    return new Response(img, { headers: { "content-type": "image/jpeg" } });
  };
  const out = await generateAnime("cat", flaky, { retryDelaysMs: [1, 1] });
  assert.equal(out.length, 2048);
  assert.equal(calls, 3);
  assert.equal(new Set(urls).size, 3); // seed nova a cada tentativa
});

test("503 persistente vira erro amigavel", async () => {
  const down = async () => new Response("busy", { status: 503 });
  await assert.rejects(
    generateAnime("cat", down, { retryDelaysMs: [1, 1] }),
    /fora do ar agora \(HTTP 503\)/,
  );
});
