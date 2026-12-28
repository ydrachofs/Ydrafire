import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  audioMessageContent,
  buildYtDlpArgs,
  downloadYouTube,
  isYouTubeUrl,
  looksLikeMp3,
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
  assert.ok(mp3.includes("--audio-format") && mp3.includes("m4a"));
});

test("baixa via runner falso e devolve buffer com titulo", async () => {
  const runner = async (cmd, args) => {
    const template = args[args.indexOf("-o") + 1];
    const dir = path.dirname(template);
    await fs.promises.writeFile(path.join(dir, "media.m4a"), Buffer.concat([Buffer.from([0,0,0,24]), Buffer.from("ftypM4A "), Buffer.alloc(2036, 1)]));
    await fs.promises.writeFile(
      path.join(dir, "media.info.json"),
      JSON.stringify({ title: "Eu sou 157", duration: 213.4 }),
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
  assert.equal(out.fileName, "Eu sou 157.m4a");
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

test("audio vai puro: sem externalAdReply, ptt false, seconds e mime certos", async () => {
  const runner = async (cmd, args) => {
    const dir = path.dirname(args[args.indexOf("-o") + 1]);
    await fs.promises.writeFile(
      path.join(dir, "media.m4a"),
      Buffer.concat([Buffer.from([0,0,0,24]), Buffer.from("ftypM4A "), Buffer.alloc(1012, 1)]),
    );
    await fs.promises.writeFile(
      path.join(dir, "media.info.json"),
      JSON.stringify({ title: "Never Gonna Give You Up", duration: 213 }),
    );
    return { stdout: "", stderr: "" };
  };
  const file = await downloadYouTube("mp3", "https://youtube.com/watch?v=dQw4w9WgXcQ", {
    runner, bin, ffmpeg: "ffmpeg",
  });
  assert.equal(file.mimetype, "audio/mp4");
  assert.equal(file.seconds, 213);
  const content = audioMessageContent(file);
  assert.equal(content.mimetype, "audio/mp4");
  assert.equal(content.ptt, false);
  assert.equal(content.seconds, 213);
  assert.ok(!("contextInfo" in content));
  assert.ok(!("fileName" in content));
});

test("looksLikeMp3 aceita ID3/frame sync e rejeita outro container", () => {
  assert.ok(looksLikeMp3(Buffer.from("ID3\x04\x00")));
  assert.ok(looksLikeMp3(Buffer.from([0xff, 0xfb, 0x90, 0x00])));
  assert.ok(!looksLikeMp3(Buffer.from("OggS\x00\x02")));
  assert.ok(!looksLikeMp3(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))); // webm
});
