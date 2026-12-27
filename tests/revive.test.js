import test from "node:test";
import assert from "node:assert/strict";
import { extractViewOnceMedia, downloadViewOnce } from "../System/ViewOnce.js";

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
