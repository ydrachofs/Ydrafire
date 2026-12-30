import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  MuseQueue,
  parseMuseRequest,
  isPublicHttpsUrl,
  quotedAudioInfo,
  audioExtension,
  formatBytes,
  saveVoiceCloneAudio,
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

test("/cl: audio marcado, extensao e tamanho", () => {
  assert.deepEqual(
    quotedAudioInfo({
      type: "audioMessage",
      msg: { mimetype: "audio/ogg; codecs=opus", seconds: 42, ptt: true },
    }),
    { mimetype: "audio/ogg; codecs=opus", seconds: 42, ptt: true },
  );
  assert.equal(
    quotedAudioInfo({
      type: "documentMessage",
      msg: { mimetype: "audio/mpeg", seconds: 10 },
    }).seconds,
    10,
  );
  assert.equal(quotedAudioInfo({ type: "imageMessage", msg: {} }), null);
  assert.equal(
    quotedAudioInfo({
      type: "documentMessage",
      msg: { mimetype: "application/pdf" },
    }),
    null,
  );
  assert.equal(quotedAudioInfo(null), null);
  assert.equal(audioExtension("audio/mpeg"), "mp3");
  assert.equal(audioExtension("audio/ogg; codecs=opus"), "ogg");
  assert.equal(audioExtension("audio/mp4"), "m4a");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1,5 KB");
});

test("/cl: salva amostra e enfileira voice-clone", async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "voice-cl-"));
  const saved = await saveVoiceCloneAudio(Buffer.from("fake-ogg-bytes"), {
    mimetype: "audio/ogg; codecs=opus",
    dir: path.join(dir, "voice-clone"),
    now: new Date("2026-12-30T22:52:00.000Z"),
  });
  assert.match(saved.fileName, /^voice-2026-12-30T22-52-00-000Z-[0-9a-f]{6}\.ogg$/);
  assert.equal(saved.sizeBytes, 14);
  assert.equal(
    await fs.promises.readFile(path.join(dir, "voice-clone", saved.fileName), "utf8"),
    "fake-ogg-bytes",
  );
  await assert.rejects(saveVoiceCloneAudio(Buffer.alloc(0), { dir }), /vazio/);

  const q = await tmpQueue();
  // Foto na fila nao bloqueia amostra de voz (nem o limite por usuario).
  for (let i = 0; i < 3; i++)
    await q.enqueue({ kind: "image", prompt: `p${i}`, chatJid: "1@g.us", requester: "dono" });
  const { job, position } = await q.enqueue({
    kind: "voice-clone",
    prompt: "voz da Yuna",
    chatJid: "1@g.us",
    requester: "dono",
    pushName: "Ikaro",
    filePath: `data/voice-clone/${saved.fileName}`,
    fileName: saved.fileName,
    seconds: 42,
    sizeBytes: saved.sizeBytes,
    mimetype: "audio/ogg; codecs=opus",
  });
  assert.equal(position, 1);
  assert.equal(job.kind, "voice-clone");
  assert.equal(job.filePath, `data/voice-clone/${saved.fileName}`);
  assert.equal(job.seconds, 42);
  assert.equal(job.status, "pending");
  const pending = await new MuseQueue(q.file).list("pending");
  assert.equal(pending.filter((j) => j.kind === "voice-clone").length, 1);
  await assert.rejects(
    q.enqueue({ kind: "voice-clone", chatJid: "1@g.us", requester: "dono" }),
    /sem caminho/,
  );
});

test("mediaUrl: so https publica", () => {
  assert.equal(isPublicHttpsUrl("https://example.com/a.jpg"), true);
  assert.equal(isPublicHttpsUrl("http://example.com/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("https://127.0.0.1/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("https://192.168.0.1/a.jpg"), false);
  assert.equal(isPublicHttpsUrl("lixo"), false);
});
