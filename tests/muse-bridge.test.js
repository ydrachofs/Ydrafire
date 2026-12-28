import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  MuseQueue,
  parseMuseRequest,
  isPublicHttpsUrl,
} from "../System/MuseBridge.js";

async function tmpQueue() {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "muse-q-"));
  return new MuseQueue(path.join(dir, "queue.json"));
}

test("parse: foto/video/padrao", () => {
  assert.deepEqual(parseMuseRequest("muse", "video um dragao"), {
    kind: "video",
    prompt: "um dragao",
  });
  assert.deepEqual(parseMuseRequest("muse", "foto: um gato"), {
    kind: "image",
    prompt: "um gato",
  });
  assert.deepEqual(parseMuseRequest("muse", "um gato"), {
    kind: "image",
    prompt: "um gato",
  });
  assert.deepEqual(parseMuseRequest("musevideo", "um gato"), {
    kind: "video",
    prompt: "um gato",
  });
});

test("fila: enqueue, posicao, claim, done, persiste", async () => {
  const q = await tmpQueue();
  const a = await q.enqueue({
    kind: "image",
    prompt: "gato",
    chatJid: "123@g.us",
    requester: "55@s.whatsapp.net",
  });
  const b = await q.enqueue({
    kind: "video",
    prompt: "dragao",
    chatJid: "123@g.us",
    requester: "55@s.whatsapp.net",
  });
  assert.equal(a.position, 1);
  assert.equal(b.position, 2);
  const claimed = await q.claim(a.job.id);
  assert.equal(claimed.status, "processing");
  await q.finish(a.job.id, "done");
  // Nova instancia le do disco (restart nao perde a fila).
  const q2 = new MuseQueue(q.file);
  const pending = await q2.list("pending");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].prompt, "dragao");
  const conflict = await q2.claim(a.job.id);
  assert.equal(conflict.conflict, true);
});

test("fila: limite por usuario e requeue", async () => {
  const q = await tmpQueue();
  for (let i = 0; i < 3; i++)
    await q.enqueue({
      kind: "image",
      prompt: `p${i}`,
      chatJid: "1@g.us",
      requester: "u1",
    });
  await assert.rejects(
    q.enqueue({ kind: "image", prompt: "p4", chatJid: "1@g.us", requester: "u1" }),
    /ja tem 3 pedidos/,
  );
  const [first] = await q.list("pending");
  await q.claim(first.id);
  const back = await q.requeue(first.id, "entrega falhou");
  assert.equal(back.status, "pending");
  assert.equal(back.error, "entrega falhou");
});

test("mediaUrl: so https publica", () => {
  assert.equal(isPublicHttpsUrl("https://example.com/a.jpg"), true);
  assert.equal(isPublicHttpsUrl("http://example.com/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("https://127.0.0.1/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("https://192.168.0.1/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("lixo"), false);
});
