import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  buildGenericArgs,
  downloadWithYtDlp,
  fetchMediaBuffer,
  mediaContent,
  sniffMedia,
} from "../System/MediaDl.js";

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(100, 1)]);
const m4a = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypM4A "), Buffer.alloc(100, 1)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);

test("sniff reconhece mp4/m4a/jpg/mp3/webp", () => {
  assert.equal(sniffMedia(mp4).kind, "video");
  assert.deepEqual(sniffMedia(m4a), { ext: "m4a", mimetype: "audio/mp4", kind: "audio" });
  assert.equal(sniffMedia(jpg).mimetype, "image/jpeg");
  assert.equal(sniffMedia(Buffer.from("ID3xxxxxx1234")).ext, "mp3");
  assert.equal(sniffMedia(Buffer.from("RIFF1234WEBPxx")).ext, "webp");
  assert.equal(sniffMedia(Buffer.from("<html>erro</html>")), null);
});

test("fetchMediaBuffer manda UA, valida tamanho e html de erro", async () => {
  let seenUa;
  const ok = await fetchMediaBuffer("https://cdn.exemplo/v.mp4", {
    fetchFn: async (url, opts) => {
      seenUa = opts.headers["User-Agent"];
      return { ok: true, headers: new Map([["content-type", "video/mp4"]]),
        arrayBuffer: async () => mp4.buffer.slice(mp4.byteOffset, mp4.byteOffset + mp4.length) };
    },
  });
  assert.match(seenUa, /Mozilla/);
  assert.equal(ok.sniff.kind, "video");
  await assert.rejects(
    fetchMediaBuffer("https://cdn.exemplo/x", {
      fetchFn: async () => ({ ok: false, status: 403, headers: new Map() }),
    }),
    /HTTP 403/,
  );
  await assert.rejects(
    fetchMediaBuffer("https://cdn.exemplo/x", {
      fetchFn: async () => ({ ok: true, headers: new Map([["content-type", "text/html"]]),
        arrayBuffer: async () => Buffer.from("<html>blocked</html>123").buffer }),
    }),
    /pagina\/erro/,
  );
});

test("mediaContent: audio m4a puro, video mp4, webp vira documento", async () => {
  const audio = await mediaContent({ buffer: m4a, seconds: 213 });
  assert.equal(audio.mimetype, "audio/mp4");
  assert.equal(audio.ptt, false);
  assert.equal(audio.seconds, 213);
  assert.ok(!("contextInfo" in audio));
  const video = await mediaContent({ buffer: mp4, caption: "oi" });
  assert.equal(video.mimetype, "video/mp4");
  assert.equal(video.caption, "oi");
  const webp = await mediaContent({ buffer: Buffer.from("RIFF1234WEBPxxxxxxxx") });
  assert.ok(webp.document);
});

test("yt-dlp generico: args e download com runner falso", async () => {
  const args = buildGenericArgs("video", "https://x.com/a/status/1", "/tmp/media.%(ext)s", "ffmpeg");
  assert.ok(args.join(" ").includes("height<=720"));
  assert.equal(args.at(-1), "https://x.com/a/status/1");
  const runner = async (cmd, a) => {
    const dir = path.dirname(a[a.indexOf("-o") + 1]);
    await fs.promises.writeFile(path.join(dir, "media.mp4"), mp4);
    await fs.promises.writeFile(path.join(dir, "media.info.json"), JSON.stringify({ title: "Post", duration: 12 }));
    return { stdout: "", stderr: "" };
  };
  const file = await downloadWithYtDlp("https://x.com/a/status/1", "video", {
    runner, bin: { cmd: "yt-dlp", prefixArgs: [] }, ffmpeg: "ffmpeg",
  });
  assert.equal(file.mimetype, "video/mp4");
  assert.equal(file.seconds, 12);
});
