import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  buildYtDlpArgs,
  downloadYouTube,
  isYouTubeUrl,
} from "../System/YouTubeDl.js";

const bin = { cmd: "yt-dlp", prefixArgs: [] };

test("valida url do youtube e rejeita outras", () => {
  assert.ok(isYouTubeUrl("https://youtube.com/watch?v=fgysUhl98As"));
  assert.ok(isYouTubeUrl("https://youtu.be/fgysUhl98As"));
  assert.ok(isYouTubeUrl("https://www.youtube.com/shorts/abc123"));
  assert.ok(!isYouTubeUrl("https://example.com/watch?v=x"));
  assert.ok(!isYouTubeUrl("https://youtube.com.evil.com/watch?v=x"));
});

test("args mp4 preferem avc1 https (m3u8/vp9 da 403) e mp3 extrai audio", () => {
  const mp4 = buildYtDlpArgs("mp4", "https://youtu.be/x", "/tmp/media.%(ext)s", "ffmpeg");
  const fmt = mp4[mp4.indexOf("-f") + 1];
  assert.ok(fmt.includes("vcodec^=avc1") && fmt.includes("protocol=https"));
  assert.ok(fmt.includes("height<=480"));
  assert.equal(mp4.at(-2), "--");
  const mp3 = buildYtDlpArgs("mp3", "https://youtu.be/x", "/tmp/media.%(ext)s", "ffmpeg");
  assert.ok(mp3.includes("--audio-format") && mp3.includes("mp3"));
});

test("baixa via runner falso e devolve buffer com titulo", async () => {
  const runner = async (cmd, args) => {
    const template = args[args.indexOf("-o") + 1];
    const dir = path.dirname(template);
    await fs.promises.writeFile(path.join(dir, "media.mp3"), Buffer.alloc(2048, 1));
    await fs.promises.writeFile(
      path.join(dir, "media.info.json"),
      JSON.stringify({ title: "Eu sou 157" }),
    );
    return { stdout: "", stderr: "" };
  };
  const out = await downloadYouTube("mp3", "https://youtu.be/fgysUhl98As", {
    runner,
    bin,
    ffmpeg: "ffmpeg",
  });
  assert.equal(out.buffer.length, 2048);
  assert.equal(out.title, "Eu sou 157");
  assert.equal(out.fileName, "Eu sou 157.mp3");
});

test("403 tenta outro player client e consegue", async () => {
  let calls = 0;
  const seen = [];
  const runner = async (cmd, args) => {
    calls++;
    seen.push(args.join(" "));
    if (calls === 1) {
      const err = new Error("Command failed");
      err.stderr = "ERROR: unable to download video data: HTTP Error 403: Forbidden";
      throw err;
    }
    const dir = path.dirname(args[args.indexOf("-o") + 1]);
    await fs.promises.writeFile(path.join(dir, "media.mp4"), Buffer.alloc(1024, 2));
    return { stdout: "", stderr: "" };
  };
  const out = await downloadYouTube("mp4", "https://youtu.be/fgysUhl98As", {
    runner,
    bin,
    ffmpeg: "ffmpeg",
    retryDelayMs: 1,
  });
  assert.equal(calls, 2);
  assert.ok(seen[1].includes("player_client=android_vr"));
  assert.equal(out.ext, "mp4");
});

test("sem yt-dlp o erro explica como instalar", async () => {
  const runner = async () => {
    throw new Error("not found");
  };
  await assert.rejects(
    downloadYouTube("mp3", "https://youtu.be/fgysUhl98As", { runner, ffmpeg: "ffmpeg" }),
    /pkg install yt-dlp/,
  );
});
