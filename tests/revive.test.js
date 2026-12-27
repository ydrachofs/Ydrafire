import test from "node:test";
import assert from "node:assert/strict";
import {
  extractViewOnceMedia,
  downloadViewOnce,
  waitForCachedMessage,
} from "../System/ViewOnce.js";
import {
  chooseCachedMessage,
  rememberViewOnceBuffer,
  getViewOnceBuffer,
  _resetViewOnceBuffers,
} from "../System/MessageCache.js";

const media = { url: "https://x", directPath: "/v/x", mediaKey: Buffer.from([1]), caption: "oi" };

test("desembrulha viewOnceMessageV2", () => {
  const found = extractViewOnceMedia({
    viewOnceMessageV2: { message: { imageMessage: { ...media, viewOnce: true } } },
  });
  assert.equal(found.mediaType, "image");
  assert.equal(found.media.caption, "oi");
});

test("aceita imageMessage solta com viewOnce e rejeita normal", () => {
  assert.ok(extractViewOnceMedia({ videoMessage: { ...media, viewOnce: true } }));
  assert.equal(extractViewOnceMedia({ imageMessage: media }), null);
  assert.equal(extractViewOnceMedia({ conversation: "oi" }), null);
});

test("baixa do cache com reupload antes do quoted capado", async () => {
  const calls = [];
  const { buffer, via } = await downloadViewOnce(
    {
      cachedMsg: { key: { id: "1" }, message: { viewOnceMessageV2: { message: { imageMessage: media } } } },
      quotedMsg: { key: { id: "1" }, message: { imageMessage: {} } },
      media,
      mediaType: "image",
    },
    {
      downloadMediaMessage: async (msg, type, opts, ctx) => {
        calls.push(typeof ctx.reuploadRequest);
        return Buffer.from("img");
      },
      downloadContentFromMessage: async () => { throw new Error("nao devia"); },
      reuploadRequest: async () => {},
      logger: {},
    }
  );
  assert.equal(via, "cache");
  assert.equal(buffer.toString(), "img");
  assert.deepEqual(calls, ["function"]);
});

test("cache 404 cai pro quoted e depois pro direto", async () => {
  let n = 0;
  const { via } = await downloadViewOnce(
    {
      cachedMsg: { key: { id: "1" }, message: {} },
      quotedMsg: { key: { id: "1" }, message: {} },
      media,
      mediaType: "image",
    },
    {
      downloadMediaMessage: async () => { n++; const e = new Error("gone"); e.status = 410; throw e; },
      downloadContentFromMessage: async () => (async function* () { yield Buffer.from("x"); })(),
      reuploadRequest: async () => {},
      logger: {},
    }
  );
  assert.equal(n, 2);
  assert.equal(via, "direct");
});

test("sem campos de download, erro lista as tentativas", async () => {
  await assert.rejects(
    downloadViewOnce(
      { cachedMsg: null, quotedMsg: null, media: {}, mediaType: "image" },
      {
        downloadMediaMessage: async () => Buffer.alloc(0),
        downloadContentFromMessage: async () => { throw new Error("nao devia"); },
        reuploadRequest: async () => {},
        logger: {},
      }
    ),
    /proto sem url/
  );
});

test("stub nao sobrescreve mensagem com conteudo no cache", () => {
  const full = { key: { id: "1" }, message: { imageMessage: media } };
  const stub = { key: { id: "1" }, messageStubType: 2 };
  const revoke = { key: { id: "1" }, message: { protocolMessage: { type: 0 } } };
  assert.equal(chooseCachedMessage(full, stub), full);
  assert.equal(chooseCachedMessage(full, revoke), full);
  // Retry entregando a versao completa substitui o stub.
  assert.equal(chooseCachedMessage(stub, full), full);
  assert.equal(chooseCachedMessage(null, stub), stub);
});

test("cache stub aparece no erro do download", async () => {
  await assert.rejects(
    downloadViewOnce(
      {
        cachedMsg: { key: { id: "1" }, messageStubType: 2 },
        quotedMsg: { key: { id: "1" }, message: { imageMessage: {} } },
        media: {},
        mediaType: "image",
      },
      {
        downloadMediaMessage: async () => { throw new Error("No valid media URL"); },
        downloadContentFromMessage: async () => { throw new Error("nao devia"); },
        reuploadRequest: async () => {},
        logger: {},
      }
    ),
    /cache: stub sem conteudo/
  );
});

test("waitForCachedMessage espera o retry entregar a mensagem", async () => {
  let calls = 0;
  const full = { key: { id: "1" }, message: { imageMessage: media } };
  const got = await waitForCachedMessage(
    async () => (++calls < 3 ? { key: { id: "1" } } : full),
    { timeoutMs: 5000, intervalMs: 1, sleep: async () => {} }
  );
  assert.equal(got, full);
  const stub = await waitForCachedMessage(async () => ({ key: { id: "1" } }), {
    timeoutMs: 5,
    intervalMs: 1,
  });
  assert.equal(stub.message, undefined);
});

test("buffer de view-once pre-baixado com TTL e limite", () => {
  _resetViewOnceBuffers();
  const now = 1_000_000;
  assert.ok(
    rememberViewOnceBuffer("g@g.us", "1", { buffer: Buffer.from("img"), mediaType: "image" }, now)
  );
  assert.equal(getViewOnceBuffer("g@g.us", "1", now).buffer.toString(), "img");
  assert.equal(getViewOnceBuffer("g@g.us", "1", now + 7 * 60 * 60 * 1000), null);
  _resetViewOnceBuffers();
});
